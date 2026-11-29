// Weather Wall settings for the website version.
// proxy: the address of your Cloudflare Worker (see cloudflare-worker.js), for example
//        'https://weather-proxy.yourname.workers.dev'. Leave '' to use no proxy.
// The board app ignores this setting: it fetches everything itself.
window.WW_CONFIG = {
  proxy: ''
};
