import { z } from 'zod'

/** Stable identifiers are stored in cards and backups. */
export const noteFonts = [
  { id: 'inter', label: 'Inter', family: 'Inter, sans-serif' },
  { id: 'source-serif-4', label: 'Source Serif 4', family: '"Source Serif 4", Georgia, serif' },
  { id: 'caveat', label: 'Caveat', family: 'Caveat, cursive' },
  { id: 'cloister-black', label: 'Cloister Black', family: '"Cloister Black", Georgia, serif' },
  { id: 'ibm-plex-mono', label: 'IBM Plex Mono', family: '"IBM Plex Mono", monospace' },
] as const

export const NOTE_FONT_SIZE_MIN = 10
export const NOTE_FONT_SIZE_MAX = 100
export const noteFontSizes = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40] as const
export const noteFontSizeSchema = z.number().int().min(NOTE_FONT_SIZE_MIN).max(NOTE_FONT_SIZE_MAX)
export const cardTypographySchema = z.object({
  titleFontId: z.string().min(1),
  bodyFontId: z.string().min(1),
  titleFontSize: noteFontSizeSchema.optional(),
  bodyFontSize: noteFontSizeSchema.optional(),
}).strict()
export type CardTypography = z.infer<typeof cardTypographySchema>

export function noteFontFamily(id?: string): string {
  return noteFonts.find((font) => font.id === id)?.family ?? noteFonts[0].family
}

export const defaultCardTypography: CardTypography = {
  titleFontId: noteFonts[0].id,
  bodyFontId: noteFonts[0].id,
}
