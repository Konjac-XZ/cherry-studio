const { execFileSync } = require('node:child_process')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const scopedRoots = ['src', 'packages', 'native', 'resources', 'tests', 'public', 'local']
const unrelatedEnvironment = new Set(['SSH_CLIENT', 'SSH_CONNECTION', 'ELECTRON_BUILDER_COMPRESSION_LEVEL'])
const workspaceDirectory = /^(?:packages|native)\/[^/]+\/$/
const generatedDirectory = /^(?:packages\/[^/]+|native\/[^/]+)\/(?:dist|node_modules|\.tsbuildinfo)\/$/

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

function digestFile(file, size) {
  if (size < 16 * 1024 * 1024) return digest(fs.readFileSync(file))
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  const fd = fs.openSync(file, 'r')
  try {
    for (let bytes; (bytes = fs.readSync(fd, buffer, 0, buffer.length, null));) hash.update(buffer.subarray(0, bytes))
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex')
}

function inScope(file, directory) {
  return directory === '.' || file === directory || file.startsWith(directory + '/')
}

function createBuildCache(directory, root = process.cwd()) {
  const disabled = {
    enabled: false,
    run: (_name, _groups, _outputs, action) => action(),
    runBatch: (stages, action) => action(stages.map(({ name }) => name))
  }
  if (!directory) return disabled
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
      .split('\0')
      .filter(Boolean)
  let tree
  let environment
  try {
    const ignored = git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory')
    const localInput = ignored.find((file) => {
      if (file === 'resources/binaries/' || file === 'native/external-app/build/' || generatedDirectory.test(file))
        return false
      if (workspaceDirectory.test(file))
        return !fs
          .readdirSync(path.join(root, file), { withFileTypes: true })
          .every((entry) => entry.isDirectory() && generatedDirectory.test(`${file}${entry.name}/`))
      return !file.startsWith('.') && !['dist/', 'out/', 'node_modules/'].includes(file) && !file.endsWith('.log')
    })
    if (localInput) {
      console.log(`[build-cache] Bypassed due to ignored build input: ${localInput}`)
      return disabled
    }
    tree = git('ls-tree', '-r', '-z', 'HEAD').map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry])
    const envFiles = fs
      .readdirSync(root)
      .filter((name) => name === '.env' || name.startsWith('.env.'))
      .sort()
      .map((name) => [name, digest(fs.readFileSync(path.join(root, name)))])
    environment = digest(
      JSON.stringify([
        process.versions,
        process.platform,
        process.arch,
        os.release(),
        root,
        envFiles,
        Object.entries(process.env)
          .filter(([name]) => !unrelatedEnvironment.has(name.toUpperCase()))
          .sort(([a], [b]) => a.localeCompare(b))
      ])
    )
  } catch (error) {
    console.log(`[build-cache] Bypassed (${error.code || 'input discovery failed'})`)
    return disabled
  }

  function inventory(outputs) {
    const result = []
    function walk(relative, excluded) {
      if (relative === excluded) return
      const absolute = path.join(root, relative)
      const stat = fs.lstatSync(absolute)
      if (stat.isDirectory()) {
        result.push([relative, 'directory'])
        for (const child of fs.readdirSync(absolute).sort()) walk(path.posix.join(relative, child), excluded)
      } else if (stat.isFile()) result.push([relative, digestFile(absolute, stat.size)])
      else throw new Error(`Unsupported cache output: ${relative}`)
    }
    for (const output of outputs) {
      if (typeof output === 'string') walk(output)
      else walk(output.path, path.posix.join(output.path, output.exclude))
    }
    return digest(JSON.stringify(result))
  }

  const sourceKeys = new Map()

  function prepare(name, groups, outputs, { key: variant, inputs: generated = [] } = {}) {
    const groupKey = JSON.stringify(groups)
    if (!sourceKeys.has(groupKey)) {
      const inputs = tree.filter(
        ([file]) => !scopedRoots.some((scope) => inScope(file, scope)) || groups.some((scope) => inScope(file, scope))
      )
      sourceKeys.set(groupKey, digest(JSON.stringify(inputs)))
    }
    const manifest = path.join(directory, `${name}.json`)
    let key
    try {
      key = digest(JSON.stringify([environment, sourceKeys.get(groupKey), outputs, variant, inventory(generated)]))
    } catch {
      console.log(`[build-cache] ${name}: bypassed because a generated input could not be verified`)
    }
    if (key) {
      try {
        const saved = JSON.parse(fs.readFileSync(manifest, 'utf8'))
        if (saved.key === key && saved.outputs === inventory(outputs)) {
          console.log(`[build-cache] ${name}: hit`)
          return
        }
      } catch {
        // Missing, invalid or unreadable output is a cache miss.
      }
    }
    console.log(`[build-cache] ${name}: miss`)
    try {
      fs.rmSync(manifest, { force: true })
    } catch {
      key = undefined
    }
    return { name, key, manifest, outputs }
  }

  function record({ name, key, manifest, outputs }) {
    if (!key) return
    const temporary = `${manifest}.${randomUUID()}.tmp`
    try {
      const verified = inventory(outputs)
      fs.mkdirSync(directory, { recursive: true })
      fs.writeFileSync(temporary, JSON.stringify({ key, outputs: verified }))
      fs.renameSync(temporary, manifest)
    } catch (error) {
      console.log(`[build-cache] ${name}: results left uncached (${error.code || 'output inventory failed'})`)
      try {
        fs.rmSync(temporary, { force: true })
      } catch {
        // The uniquely named temporary file will never be read as a cache entry.
      }
    }
  }

  return {
    enabled: true,
    run(name, groups, outputs, action, options) {
      const stage = prepare(name, groups, outputs, options)
      if (!stage) return true
      const result = action()
      if (result !== false) record(stage)
      return result
    },
    runBatch(stages, action) {
      const misses = stages.map(({ name, groups, outputs }) => prepare(name, groups, outputs)).filter(Boolean)
      if (!misses.length) return
      action(misses.map(({ name }) => name))
      for (const stage of misses) record(stage)
    }
  }
}

module.exports = { createBuildCache }
