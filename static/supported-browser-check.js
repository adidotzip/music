// IMPORTANT. This file must be imported as separate entry point
// and it cannot use any modern JS syntax.

var isSupportedBrowser =
	'noModule' in HTMLScriptElement.prototype &&
	'timeout' in AbortSignal &&
	typeof CSS !== 'undefined' &&
	CSS.supports('color: color-mix(in oklab, black, black)') &&
	// Container queries
	'container' in document.documentElement.style

if (!isSupportedBrowser) {
	document.getElementById('unsupported-browser').removeAttribute('hidden')
	document.getElementById('app').style.display = 'none'
}
