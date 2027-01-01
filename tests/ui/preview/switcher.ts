// Local preview only: picks one of the five proposed chat styles. Nothing here is part of the app.
import './chat-styles.css'

const styles = [
  ['', 'Current'],
  ['thread', '1 · Neon Thread'],
  ['wave', '2 · Soft Round'],
  ['line', '3 · Status Line'],
  ['glass', '4 · Dock Glass'],
  ['signal', '5 · Signal Timeline'],
] as const

const bar = document.createElement('div')
bar.className = 'preview-switcher'
const choose = (id: string) => {
  document.documentElement.dataset.chatStyle = id
  localStorage.setItem('preview-chat-style', id)
  for (const b of bar.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === id))
}
for (const [id, name] of styles) {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.id = id
  button.textContent = name
  button.onclick = () => choose(id)
  bar.append(button)
}
document.body.append(bar)
choose(new URLSearchParams(location.search).get('style') ?? localStorage.getItem('preview-chat-style') ?? '')
