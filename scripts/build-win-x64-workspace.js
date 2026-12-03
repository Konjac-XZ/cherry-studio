const fs = require('node:fs')
const path = require('node:path')

const { checkTasks, createPlan } = require('./validation/plan.mjs')

const root = path.resolve(__dirname, '..')
const workspaceInputs = ['packages', 'native/system-speech']
const providerDirectory = 'packages/ai-sdk-provider'
const speechDirectory = 'native/system-speech'
const postinstallPackages = [
  '@cherrystudio/remote-protocol',
  '@cherrystudio/remote-transport',
  '@cherrystudio/system-speech'
]

function readPackage(directory) {
  return JSON.parse(fs.readFileSync(path.join(root, directory, 'package.json'), 'utf8'))
}

const workspaces = new Map(
  [
    ...fs
      .readdirSync(path.join(root, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, 'packages', entry.name, 'package.json')))
      .map((entry) => `packages/${entry.name}`),
    speechDirectory
  ].map((directory) => {
    const manifest = readPackage(directory)
    return [manifest.name, { directory, scripts: manifest.scripts }]
  })
)

function prepareWorkspace(run, env, cache) {
  const prepare = () =>
    run('Workspace preparation', 'pnpm', ['run', 'postinstall'], {
      ...env,
      VALIDATION_SKIP_WORKSPACE_BUILD: 'false'
    })
  const scripts = readPackage('.').scripts
  const postinstall = fs.readFileSync(path.join(__dirname, 'validation', 'postinstall.mjs'), 'utf8')
  const command = [
    'pnpm run build:agent-runtimes',
    ...postinstallPackages.map((name) => `pnpm --filter ${name} build`)
  ].join(' && ')
  if (
    scripts.postinstall !== 'node scripts/validation/postinstall.mjs' ||
    scripts['build:agent-runtimes'] !==
      'pnpm --filter "@cherrystudio/agent-runtime*" --filter @cherrystudio/agent-behavior run build' ||
    !postinstall.includes(`'${command}'`)
  )
    return prepare()

  const outputs = []
  for (const [name, { directory }] of workspaces) {
    if (
      name.startsWith('@cherrystudio/agent-runtime') ||
      name === '@cherrystudio/agent-behavior' ||
      postinstallPackages.includes(name)
    ) {
      const output = `${directory}/dist`
      outputs.push(directory === speechDirectory ? { path: output, exclude: 'native' } : output)
    }
  }
  return cache.run('workspace', workspaceInputs, outputs, () =>
    run(
      'Workspace preparation',
      'pnpm',
      [
        '--filter',
        '"@cherrystudio/agent-runtime*"',
        '--filter',
        '@cherrystudio/agent-behavior',
        ...postinstallPackages.flatMap((name) => ['--filter', name]),
        '--workspace-concurrency=6',
        'run',
        'build'
      ],
      env
    )
  )
}

function checkTypes(run, env, cache) {
  const rootScripts = readPackage('.').scripts
  const typeEnv = { ...env, VALIDATION_WORKSPACE_PREPARED: 'true' }
  if (env.VALIDATION_PLAN || rootScripts.typecheck !== 'pnpm check --all --group types') {
    run('Type checks', 'pnpm', ['run', 'typecheck'], typeEnv)
    return
  }

  cache.run('workspace-provider', [providerDirectory], [`${providerDirectory}/dist`], () =>
    run('AI SDK provider preparation', 'pnpm', ['--filter', '@cherrystudio/ai-sdk-provider', 'build'], typeEnv)
  )

  const checker = path.join(path.dirname(require.resolve('tsrs/package.json')), 'bin', 'tsrs')
  for (const task of createPlan([], 'Explicit full validation').tasks) {
    const { group, args } = checkTasks[task]
    if (group !== 'types') continue

    const workspace =
      args.length === 3 && args[0] === '--filter' && args[2] === 'typecheck' ? workspaces.get(args[1]) : undefined
    const prefix = workspace ? 'pnpm --workspace-root exec tsrs ' : 'tsrs '
    const script = workspace ? workspace.scripts?.typecheck : args.length === 1 ? rootScripts[args[0]] : undefined
    const commands = script?.split(' && ').map((command) => {
      if (!command.startsWith(prefix)) return undefined
      const argv = command.slice(prefix.length)
      const match = /^(?:--noEmit -p ([\w./-]+\.json)(?: --composite false)?|-p ([\w./-]+\.json) --noEmit)$/.exec(argv)
      return match && { argv: argv.split(' '), config: match[1] ?? match[2] }
    })
    const direct = commands?.every(Boolean)
    const scoped = direct && workspace && commands.every(({ config }) => config.startsWith(`${workspace.directory}/`))
    cache.run(task, scoped ? workspaceInputs : ['.'], [], () => {
      if (!direct) run(task, 'pnpm', args, typeEnv)
      else for (const { argv } of commands) run(task, process.execPath, [checker, ...argv], typeEnv, false)
    })
  }
}

module.exports = { prepareWorkspace, checkTypes }
