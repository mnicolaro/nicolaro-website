/* Web-only market controls. The frame is on TradingView's origin, separate from private calendar data. */
(function(root){
'use strict';
if(/(?:^|[?&])board=1(?:&|$)/.test(root.location.search))return;
var $=function(id){return document.getElementById(id)},frame=$('marketFrame'),defaults=['AMEX:SPY','NASDAQ:QQQ','AMEX:DIA','NASDAQ:AAPL','NASDAQ:MSFT','NYSE:JPM'],mode='on',size='large',last=null,custom=[],active=false,current='',timer=null;
function valid(v){return typeof v==='string'&&/^[A-Z0-9_-]{1,15}:[A-Z0-9._-]{1,20}$/.test(v)}
function clean(values){return Array.isArray(values)?Array.from(new Set(values.filter(valid))).slice(0,12):[]}
try{var prefs=JSON.parse(localStorage.getItem('shared-market-preferences-v1')||'{}');if(['on','off','follow'].includes(prefs.mode))mode=prefs.mode;custom=clean(prefs.symbols);if(['normal','large','extra'].includes(prefs.size))size=prefs.size}catch(e){}
function save(){try{localStorage.setItem('shared-market-preferences-v1',JSON.stringify({mode:mode,symbols:custom,size:size}))}catch(e){}}
function symbols(){return custom.length?custom:clean(last&&last.symbols).length?clean(last.symbols):defaults}
function show(force){
 if(!active)return;
 var syms=symbols(),enabled=mode==='on'||mode==='follow'&&(!last||last.enabled!==false);
 $('marketTicker').hidden=!enabled;
 $('stockStatus').textContent=enabled?'Watchlist: '+syms.map(function(x){return x.split(':')[1]}).join(', ')+' · Quotes may be delayed.':'Stock ticker disabled for this browser.';
 $('sharedStockMode').value=mode;$('sharedStockSize').value=size;$('marketTicker').setAttribute('data-stock-size',size);
 $('calendarTickers').hidden=$('newsTicker').hidden&&$('marketTicker').hidden;
 if(!enabled){clearTimeout(timer);frame.onload=null;frame.removeAttribute('src');current='';return}
 var fallback='market-widget.html?v=21#'+encodeURIComponent(syms.join(','));$('openMarket').href=fallback;
 // Same provider URL and options produced by the official legacy ticker embed.
 // No calendar URL, authentication values or media access links are sent.
 var u='https://www.tradingview-widget.com/embed-widget/ticker-tape/?locale=en#'+encodeURIComponent(JSON.stringify({symbols:syms.map(function(s){return {proName:s,description:''}}),showSymbolLogo:false,colorTheme:'light',isTransparent:false,displayMode:'regular',locale:'en',width:'100%',height:72,utm_source:'www.nicolaro.com',utm_medium:'widget_new',utm_campaign:'ticker-tape'}));
 if(u===current&&!force)return;
 clearTimeout(timer);current=u;$('marketLoadStatus').textContent='Loading market quotes…';
 frame.onload=function(){if(active&&current===u){clearTimeout(timer);$('marketLoadStatus').textContent='Quotes may be delayed.'}};
 frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');frame.setAttribute('loading','eager');frame.src=u;
 timer=setTimeout(function(){if(active&&current===u)$('marketLoadStatus').textContent='If quotes are missing, open the ticker or retry.'},15000);
}
function update(stocks){active=true;last=stocks||null;$('sharedStockOptions').hidden=false;$('marketControls').hidden=false;show(false)}
function clear(){active=false;last=null;current='';clearTimeout(timer);frame.onload=null;frame.removeAttribute('src');$('marketTicker').hidden=true;$('sharedStockOptions').hidden=true;$('marketControls').hidden=true}
$('sharedStockMode').onchange=function(){if(!active)return;mode=this.value;save();show(false)};
$('sharedStockSize').onchange=function(){if(!active)return;size=this.value;save();show(false)};
$('sharedWatchlist').value=custom.join(', ');
$('saveSharedWatchlist').onclick=function(){
 if(!active)return;var raw=$('sharedWatchlist').value.trim(),values=raw?raw.toUpperCase().split(/[\s,]+/):[];
 if(values.length>12||values.some(function(x){return !valid(x)})){$('stockStatus').textContent='Use up to 12 EXCHANGE:SYMBOL entries, separated by commas.';return}
 custom=clean(values);save();show(true)
};
$('retryMarket').onclick=function(){show(true)};
root.SharedMarket={update:update,clear:clear};
})(window);
