import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, basename, dirname, join } from 'node:path'

// Reserve the final directory in one operation. Never merge a template into an existing project.
export async function destination() {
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

export function finish(target) {
  console.log(
    'Created a BingoX app in ' +
      target +
      '\n\n  cd ' +
      JSON.stringify(target) +
      '\n  npm install\n  npm run dev\n',
  )
}
