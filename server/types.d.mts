// Shared types for the TypeScript server modules. Import them with `import type`,
// so this file is erased at run time and never has to be deployed.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { FeatureKey, FeatureState } from './features.mjs'

export type Row = Record<string, any>
export type FeatureStates = Partial<Record<FeatureKey, FeatureState>>

/** The database helpers and validators that store.mjs hands to every module. */
export type StoreContext = {
  db: DatabaseSync
  get: (sql: string, ...args: SQLInputValue[]) => any
  all: (sql: string, ...args: SQLInputValue[]) => any[]
  run: (
    sql: string,
    ...args: SQLInputValue[]
  ) => { changes: number | bigint; lastInsertRowid: number | bigint }
  transaction: <T>(work: () => T) => T
  /** Trims and checks the length. Throws a RequestError. */
  text: (value: unknown, max?: number, min?: number) => string
  /** Accepts positive safe integers only. Throws a RequestError. */
  id: (value: unknown) => number
  requireValue: (test: unknown, message?: string, status?: number) => void
}
