#!/usr/bin/env node
import { runCli } from '../dist/commands.js'
process.exitCode = await runCli(process.argv.slice(2))
