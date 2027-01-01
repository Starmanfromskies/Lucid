// Text before an '@' in an address looks like a site but is only a name: 'https://bank.com@evil.com'
// opens evil.com. The shown address leaves it out, so it names the site that really opens.
export function shownLink(part: string): { text: string; title?: string } | null {
  let url: URL
  try {
    url = new URL(part)
  } catch {
    return null
  }
  const named = url.username || url.password
  url.username = url.password = ''
  const text = named ? url.href : part
  // Letters of other alphabets can imitate a known name. The tooltip shows the technical form.
  const foreign = url.host.split('.').some((label) => label.startsWith('xn--'))
  return foreign ? { text, title: 'Opens ' + url.host } : { text }
}
