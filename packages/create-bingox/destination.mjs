import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, basename, dirname, join } from 'node:path'

export async function run(create) {
  const command = process.argv[2]
  if (command === 'doctor' || command === 'upgrade') {
    const { maintain } = await import('./upgrade.mjs')
    // Generate outside the user's project. The source and prebuilt CLIs must
    // inspect exactly the same packages they would create for a new app.
    const root = await mkdtemp(join(tmpdir(), 'bingox-inspect-'))
    try {
      const snapshot = join(root, 'template')
      await create(snapshot, 'template')
      maintain(command, process.argv.slice(3), snapshot)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
    return
  }
  const { target, name } = await destination()
  await create(target, name)
  finish(target)
}

// Reserve the final directory in one operation. Never merge a template into an existing project.
async function destination() {
  const target = resolve(process.argv[2] || 'my-bingox-app')
  const name = basename(target)
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(name) || name.length > 214 || name === 'node_modules') {
    throw new Error('BingoX: Use a valid lowercase package name for the project directory.')
  }
  await mkdir(dirname(target), { recursive: true })
  try {
    await mkdir(target)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    throw new Error(
      'BingoX: The directory already exists. Choose a new directory. No files were changed.',
    )
  }
  await writeFile(join(target, '.gitignore'), 'node_modules/\ndist/\n*.local\n')
  return { target, name }
}

function finish(target) {
  console.log(
    'Created a BingoX app in ' +
      target +
      '\n\n  cd ' +
      JSON.stringify(target) +
      '\n  npm install\n  npm run dev\n',
  )
}
