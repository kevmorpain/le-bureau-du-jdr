import { z } from 'zod'

// Read from a query, where every value is text.
export const characterSpellDeleteSchema = z.object({
  spellId: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().positive().safe()),
})
