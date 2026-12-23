// A message of up to three emoji and nothing else is shown large and without a bubble.
const emojiOnly =
  /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3\s]+$/u

export function isLargeEmoji(text: string) {
  if (!text || text.length > 48 || !emojiOnly.test(text) || !/[^\s\u200d\ufe0f\u20e3]/u.test(text))
    return false
  const parts = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)]
  return parts.filter((part) => part.segment.trim()).length <= 3
}
