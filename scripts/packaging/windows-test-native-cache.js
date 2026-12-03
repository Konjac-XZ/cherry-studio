const { execFileSync } = require('node:child_process')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

function fileDigest(file) {
  return sha256(fs.readFileSync(file))
}

function treeDigest(file) {
  if (!fs.statSync(file).isDirectory()) return fileDigest(file)
  const entries = fs.readdirSync(file).sort()
  return sha256(JSON.stringify(entries.map((entry) => [entry, treeDigest(path.join(file, entry))])))
}

function toolchainFingerprint() {
  const options = { encoding: 'utf8', timeout: 15000, windowsHide: true }
  const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  const installations = JSON.parse(
    execFileSync(
      vswhere,
      [
        '-products',
        '*',
        '-prerelease',
        '-requires',
        'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-format',
        'json',
        '-utf8'
      ],
      options
    )
  )
  if (!installations.length) throw new Error('Visual Studio C++ tools were not found')

  // The two native builds can select different installations. An update to either invalidates these outputs.
  const compilers = installations.map(({ installationPath, installationVersion, updateDate }) => {
    const vc = path.join(installationPath, 'VC')
    const version = fs
      .readFileSync(path.join(vc, 'Auxiliary/Build/Microsoft.VCToolsVersion.default.txt'), 'utf8')
      .trim()
    const msvc = path.join(vc, 'Tools/MSVC', version)
    return [
      installationPath,
      installationVersion,
      updateDate,
      version,
      fs.existsSync(path.join(msvc, 'atlmfc/include/atlbase.h')),
      ...['cl.exe', 'c1xx.dll', 'c2.dll', 'link.exe'].map((file) =>
        fileDigest(path.join(msvc, 'bin/Hostx64/x64', file))
      )
    ]
  })
  const registry = execFileSync(
    path.join(process.env.SystemRoot, 'System32/reg.exe'),
    ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows Kits\\Installed Roots', '/v', 'KitsRoot10', '/reg:32'],
    options
  )
  const sdkRoot = /^\s*KitsRoot10\s+REG_\w+\s+(.+)$/m.exec(registry)?.[1].trim()
  if (!sdkRoot) throw new Error('Windows SDK installation was not found')
  const sdkLib = path.join(sdkRoot, 'Lib')
  const sdkVersions = fs
    .readdirSync(sdkLib)
    .filter((entry) => /^10\.\d+\.\d+\.\d+$/.test(entry))
    .sort()
  if (!sdkVersions.length) throw new Error('Windows SDK versions were not found')
  const sdks = sdkVersions.map((version) => {
    const libraries = path.join(sdkLib, version, 'um/x64')
    return [
      version,
      ...['kernel32.lib', 'sapi.lib', 'ole32.lib', 'windowsapp.lib'].map((file) =>
        fileDigest(path.join(libraries, file))
      )
    ]
  })
  const environment = Object.entries(process.env)
    .filter(([name]) => /^(?:PATH$|VS|VC|WindowsSDK|INCLUDE$|LIB(?:PATH)?$|PYTHON|NODE_GYP)/i.test(name))
    .sort()
  return [process.version, os.release(), compilers, sdkRoot, sdks, environment]
}

function sqliteNativeInputs(moduleRoot, electronVersion) {
  const moduleRequire = createRequire(path.join(moduleRoot, 'package.json'))
  const rebuildEntry = require.resolve('@electron/rebuild')
  const rebuildRequire = createRequire(rebuildEntry)
  const headers = path.join(os.homedir(), '.electron-gyp', electronVersion)
  return [
    ...['package.json', 'binding.gyp', 'lib/binding.js', 'src', 'deps'].map((file) => path.join(moduleRoot, file)),
    path.dirname(moduleRequire.resolve('node-addon-api/package.json')),
    path.dirname(rebuildEntry),
    rebuildRequire.resolve('node-gyp/package.json'),
    path.join(headers, 'include/node'),
    path.join(headers, 'x64/node.lib')
  ]
}

function writePrivateArtifact(destination, artifact) {
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  const temporary = `${destination}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, artifact, { flag: 'wx' })
    fs.renameSync(temporary, destination)
  } finally {
    fs.rmSync(temporary, { force: true })
  }
}

function inspectArtifact(artifact) {
  if (artifact.length >= 64 && artifact.readUInt16LE(0) === 0x5a4d) {
    const header = artifact.readUInt32LE(0x3c)
    if (header >= 64 && header + 6 <= artifact.length && artifact.readUInt32LE(header) === 0x4550) {
      if (artifact.readUInt16LE(header + 4) === 0x8664) return sha256(artifact)
    }
  }
  throw new Error('Expected a Windows x64 PE binary')
}

function hasCustomNativeEnvironment(env) {
  // Compiler and header overrides can reference files outside the standard toolchain.
  return Object.entries(env).some(
    ([name, value]) =>
      value &&
      /^(?:_?CL_?|_?LINK_?|INCLUDE|LIB(?:PATH)?|VSCMD_ARG_TGT_ARCH|GYP_.*|npm_(?:package_)?config_(?:node_gyp_)?(?:nodedir|dist_?url|msvs_version|sqlite3|force_build))$/i.test(
        name
      )
  )
}

function createWindowsTestNativeCache() {
  const root = process.env.CHERRY_WINDOWS_BUILD_CACHE
  if (!root || process.platform !== 'win32' || process.arch !== 'x64') return null
  if (hasCustomNativeEnvironment(process.env)) {
    console.log('[windows-test-native] bypassing cache with a custom compiler environment')
    return null
  }

  try {
    const toolchain = sha256(JSON.stringify(toolchainFingerprint()))
    const implementation = fileDigest(__filename)
    function entry(component, inputs) {
      const sources = inputs().map((file) => [fs.realpathSync(file), treeDigest(file)])
      const key = sha256(JSON.stringify([implementation, toolchain, component, sources]))
      return path.join(root, 'native', `${component}-${key}.bin`)
    }

    return {
      toolchain,
      restore(component, inputs, destination) {
        try {
          const cached = fs.readFileSync(entry(component, inputs))
          const artifact = cached.subarray(64)
          if (inspectArtifact(artifact) !== cached.subarray(0, 64).toString('ascii')) {
            throw new Error('Checksum mismatch')
          }
          writePrivateArtifact(destination, artifact)
          console.log(`[windows-test-native] ${component} cache hit`)
          return true
        } catch (error) {
          if (error.code !== 'ENOENT')
            console.warn(`[windows-test-native] ${component} cache ignored: ${error.message}`)
          return false
        }
      },
      save(component, inputs, source) {
        try {
          const artifact = fs.readFileSync(source)
          const digest = inspectArtifact(artifact)
          writePrivateArtifact(entry(component, inputs), Buffer.concat([Buffer.from(digest), artifact]))
          console.log(`[windows-test-native] ${component} cached`)
        } catch (error) {
          console.warn(`[windows-test-native] ${component} cache unavailable: ${error.message}`)
        }
      }
    }
  } catch (error) {
    console.warn(`[windows-test-native] cache unavailable: ${error.message}`)
    return null
  }
}

module.exports = { createWindowsTestNativeCache, hasCustomNativeEnvironment, sqliteNativeInputs, writePrivateArtifact }
