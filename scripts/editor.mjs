import { execFileSync } from 'node:child_process'

execFileSync('python3', ['-I', 'tools/vscode/vsix.py'], { stdio: 'inherit' })
