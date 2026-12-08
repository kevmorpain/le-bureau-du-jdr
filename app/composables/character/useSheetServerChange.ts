import type { InjectionKey } from 'vue'

/** Runs a change that only the server can make: false, and nothing is sent, while earlier changes still wait offline. */
export type SheetServerChange = (change: () => Promise<unknown>) => Promise<boolean>

export const sheetServerChangeKey: InjectionKey<SheetServerChange> = Symbol('sheetServerChange')
