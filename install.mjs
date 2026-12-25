#!/usr/bin/env node
/**
 * Install dsh-proxy-control into a DSH profile.
 *
 * Usage:
 *   node install.mjs [--profile desktop] [--home <dsh home>] [--dry-run]
 *
 * The profile's package.json and cordis.patch.yml are backed up first.
 * The package is copied into <profile>/node_modules and registered as a
 * profile bundle, which is the same shape DSH uses for its own optional
 * bundles. No network or package manager is required.
 */
import { cp, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_NAME = 'dsh-proxy-control'
const packageRoot = dirname(fileURLToPath(import.meta.url))

function arg(name, fallback) {
  const index = process.argv.indexOf(name)
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

const profileName = arg('--profile', 'desktop')
const dshHome = arg('--home', process.env.DSH_HOME || join(homedir(), '.dsh'))
const profileDir = join(dshHome, 'profiles', profileName)
const dryRun = process.argv.includes('--dry-run')

const profilePackage = join(profileDir, 'package.json')
const profilePatch = join(profileDir, 'cordis.patch.yml')
if (!existsSync(profilePackage)) {
  console.error(`DSH profile not found: ${profileDir}`)
  process.exit(1)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = join(profileDir, '.proxy-control-backups', stamp)
const targetDir = join(profileDir, 'node_modules', PACKAGE_NAME)

const rawPackage = await readFile(profilePackage, 'utf8')
const profile = JSON.parse(rawPackage)
profile.dependencies = profile.dependencies || {}
profile.dependencies[PACKAGE_NAME] = `file:${packageRoot.replace(/\\/g, '/')}`
profile.dsh = profile.dsh || {}
profile.dsh.profile = profile.dsh.profile || {}
profile.dsh.profile.bundles = Array.isArray(profile.dsh.profile.bundles) ? profile.dsh.profile.bundles : []
if (!profile.dsh.profile.bundles.includes(PACKAGE_NAME)) profile.dsh.profile.bundles.push(PACKAGE_NAME)

console.log(`DSH profile : ${profileDir}`)
console.log(`Backup      : ${backupDir}`)
console.log(`Install to  : ${targetDir}`)
console.log(`Registered  : ${profile.dsh.profile.bundles.join(', ')}`)

if (dryRun) {
  console.log('Dry run only. No files changed.')
  process.exit(0)
}

await mkdir(backupDir, { recursive: true })
await copyFile(profilePackage, join(backupDir, 'package.json'))
if (existsSync(profilePatch)) await copyFile(profilePatch, join(backupDir, 'cordis.patch.yml'))

if (existsSync(targetDir)) await rm(targetDir, { recursive: true, force: true })
await mkdir(targetDir, { recursive: true })
for (const file of ['package.json', 'cordis.patch.yml', 'README.md']) {
  const source = join(packageRoot, file)
  if ((await stat(source)).isFile()) await copyFile(source, join(targetDir, file))
}
await cp(join(packageRoot, 'lib'), join(targetDir, 'lib'), { recursive: true })

const temporary = `${profilePackage}.proxy-control.tmp`
await writeFile(temporary, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
await rename(temporary, profilePackage)

console.log('')
console.log('Installed. Fully quit DeepSeek Harness (including the tray icon), then start it again.')
console.log('Recommended: launch with launcher\\launch-deepseek-direct.cmd so the process never inherits Clash proxy variables.')
console.log('After restart open Settings -> 网络代理. The default mode is direct; switch to custom if you want DSH to use Clash on demand.')
console.log(`To roll back: close DSH, delete "${targetDir}", and restore package.json from "${backupDir}".`)
