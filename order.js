import { solve } from './src/solve.ts'

try {
  for (const name of solve(process.argv[2] ?? '/frames')) console.log(name)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
