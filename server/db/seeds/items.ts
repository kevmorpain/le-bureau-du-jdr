import { db } from '~~/server/utils/db'
import { seedItems } from './lib/seedItems'

export default async function seed() {
  return seedItems(db)
}
