// Opens the copy page. If you are on Canvas when you click, its address is filled in.
chrome.action.onClicked.addListener(tab => {
  let from = ''
  try { const u = new URL(tab.url); if (/^https?:$/.test(u.protocol)) from = u.origin } catch {}
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') + (from ? '?from=' + encodeURIComponent(from) : ''), index: tab.index + 1 })
})
