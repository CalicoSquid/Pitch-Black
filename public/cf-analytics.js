// Cloudflare Web Analytics: cookieless page views, loaded on every page.
// Public beacon token for thisquiet.world. Reporting credentials never belong here.
(function () {
  var TOKEN = 'a2ca2c32a4b54ceeadc314b91407b536'
  var host = location.hostname
  // Only the live site: skip dev, deploy previews, recordings and visitors who opt out.
  if (!TOKEN || (host !== 'thisquiet.world' && host !== 'www.thisquiet.world') ||
      navigator.globalPrivacyControl || navigator.doNotTrack === '1' ||
      // A doorway page's live window is the homepage in an iframe: the doorway already counted the visit.
      /(?:^|[?&])embed=1(?:&|$)/.test(location.search) ||
      document.querySelector('script[data-cf-beacon]')) return
  var s = document.createElement('script')
  s.defer = true
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js'
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: TOKEN, spa: false }))
  document.head.appendChild(s)
})()
