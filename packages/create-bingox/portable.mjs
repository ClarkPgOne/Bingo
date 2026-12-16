#!/usr/bin/env node
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { destination, finish } from './destination.mjs'

// The release archive carries a prebuilt snapshot. Creating a project needs no registry.
const { target, name } = await destination()
await cp(new URL('./template/', import.meta.url), target, {
  recursive: true,
  force: false,
})
const file = join(target, 'package.json')
const app = JSON.parse(await readFile(file, 'utf8'))
await writeFile(file, JSON.stringify({ ...app, name }, null, 2) + '\n')
finish(target)
