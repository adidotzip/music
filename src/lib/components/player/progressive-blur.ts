import type { LayoutMode } from '#lib/components/ListDetailsLayout.svelte'

type Ramp = readonly [start: number, end: number]

interface BlurMask {
	/** Where the layer starts to appear and where it covers everything, as a fraction. */
	across?: Ramp
	down?: Ramp
	/** Where the layer starts to disappear again and where it is gone. */
	leave?: Ramp
}

interface BlurLayer {
	/** Width of the shrunken picture. The smaller it is, the stronger the blur. */
	width: number
	masks: Partial<Record<LayoutMode, BlurMask>>
}

/**
 * Each layer starts later than the weaker one below it, so the blur grows toward the lyrics
 * instead of starting at a line. The strong ones also let go before the top and the bottom.
 */
export const BLUR_LAYERS: readonly BlurLayer[] = [
	{
		width: 24,
		masks: {
			both: { across: [0, 0.45] },
			details: { down: [0, 0.25] },
			list: { down: [0.3, 1] },
		},
	},
	{
		width: 12,
		masks: {
			both: { across: [0.12, 0.6], down: [-0.1, 0.25], leave: [0.8, 1.1] },
			details: { down: [0, 0.4], leave: [0.8, 1.1] },
		},
	},
	{
		width: 6,
		masks: {
			both: { across: [0.25, 0.85], down: [0, 0.35], leave: [0.7, 1] },
			details: { down: [0.05, 0.5], leave: [0.7, 1] },
		},
	},
]
const ASPECT_RATIO = 2
/** Without noise, rounding the faint parts of a layer would leave visible stripes. */
const MASK_NOISE = 4 / 255
const OPAQUE = 255

/** Has no slope at its ends, where a linear ramp would leave a visible edge. */
const ease = (position: number, [start, end]: Ramp): number => {
	const value = Math.min(1, Math.max(0, (position - start) / (end - start)))

	return value * value * (3 - 2 * value)
}

/** @returns opacity of a layer from 0 to 1, at a position given as fractions. */
export const getMaskOpacity = (mask: BlurMask, x: number, y: number): number =>
	(mask.across ? ease(x, mask.across) : 1) *
	(mask.down ? ease(y, mask.down) : 1) *
	(mask.leave ? 1 - ease(y, mask.leave) : 1)

export const createCanvas = (width: number, height: number): HTMLCanvasElement => {
	const element = document.createElement('canvas')
	element.width = width
	element.height = height

	return element
}

/** The opacity of every layer in a color channel of its own, starting at the bottom row. */
const createMaskPixels = (layoutMode: LayoutMode, width: number, height: number): Uint8Array => {
	const pixels = new Uint8Array(width * height * 4)
	for (let index = 0; index < width * height; index += 1) {
		const x = ((index % width) + 0.5) / width
		const y = 1 - (Math.floor(index / width) + 0.5) / height
		for (const [channel, { masks }] of BLUR_LAYERS.entries()) {
			const mask = masks[layoutMode]
			const opacity = mask ? getMaskOpacity(mask, x, y) : 0
			const isPartial = opacity > 0 && opacity < 1
			const noise = isPartial ? (Math.random() - 0.5) * MASK_NOISE : 0
			pixels[index * 4 + channel] = Math.round(
				Math.min(1, Math.max(0, opacity + noise)) * OPAQUE,
			)
		}
	}

	return pixels
}

const VERTEX_SHADER = `
attribute vec2 position;
varying vec2 uv;
void main() {
	uv = position * 0.5 + 0.5;
	gl_Position = vec4(position, 0.0, 1.0);
}`

const MIX_SHADER = `
precision mediump float;
varying vec2 uv;
uniform sampler2D picture;
uniform sampler2D interrupted;
uniform float opacity;
void main() {
	gl_FragColor = vec4(mix(texture2D(picture, uv).rgb, texture2D(interrupted, uv).rgb, opacity), 1.0);
}`

/** Averages 16 points of the area that a pixel of the smaller picture covers. */
const SHRINK_SHADER = `
precision highp float;
varying vec2 uv;
uniform sampler2D picture;
uniform vec2 size;
void main() {
	vec3 sum = vec3(0.0);
	for (int x = 0; x < 4; x++) {
		for (int y = 0; y < 4; y++) {
			sum += texture2D(picture, uv + (vec2(x, y) - 1.5) / (4.0 * size)).rgb;
		}
	}
	gl_FragColor = vec4(sum / 16.0, 1.0);
}`

/** A cubic filter stretches the small pictures smoothly, a linear one leaves visible squares. */
const BLUR_SHADER = `
precision highp float;
varying vec2 uv;
uniform sampler2D picture;
uniform sampler2D masks;
uniform sampler2D layer0;
uniform sampler2D layer1;
uniform sampler2D layer2;
uniform vec3 widths;

vec3 stretched(sampler2D layer, float width) {
	vec2 size = vec2(width, width / ${ASPECT_RATIO.toFixed(1)});
	vec2 point = uv * size - 0.5;
	vec2 f = fract(point);
	point -= f;
	vec2 f2 = f * f;
	vec2 f3 = f2 * f;
	vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
	vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
	vec2 w3 = f3 / 6.0;
	vec2 g0 = w0 + w1;
	vec2 g1 = 1.0 - g0;
	vec2 h0 = (point - 0.5 + w1 / g0) / size;
	vec2 h1 = (point + 1.5 + w3 / g1) / size;
	return g0.y * (g0.x * texture2D(layer, h0).rgb + g1.x * texture2D(layer, vec2(h1.x, h0.y)).rgb)
		+ g1.y * (g0.x * texture2D(layer, vec2(h0.x, h1.y)).rgb + g1.x * texture2D(layer, h1).rgb);
}

void main() {
	vec3 mask = texture2D(masks, uv).rgb;
	vec3 color = texture2D(picture, uv).rgb;
	color = mix(color, stretched(layer0, widths.x), mask.r);
	color = mix(color, stretched(layer1, widths.y), mask.g);
	color = mix(color, stretched(layer2, widths.z), mask.b);
	gl_FragColor = vec4(color, 1.0);
}`

const createProgram = (gl: WebGLRenderingContext, fragmentSource: string): WebGLProgram => {
	const program = gl.createProgram()
	for (const [type, source] of [
		[gl.VERTEX_SHADER, VERTEX_SHADER],
		[gl.FRAGMENT_SHADER, fragmentSource.trim()],
	] as const) {
		const shader = gl.createShader(type)
		invariant(shader, 'The graphics context is lost')
		gl.shaderSource(shader, source)
		gl.compileShader(shader)
		gl.attachShader(program, shader)
		gl.deleteShader(shader)
	}
	gl.linkProgram(program)
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		throw new Error(`Backdrop shader failed: ${gl.getProgramInfoLog(program)}`)
	}

	return program
}

const createTexture = (gl: WebGLRenderingContext): WebGLTexture => {
	const texture = gl.createTexture()
	gl.bindTexture(gl.TEXTURE_2D, texture)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)

	return texture
}

/** Also defines the size, for textures that are drawn on. */
const setPixels = (
	gl: WebGLRenderingContext,
	width: number,
	height: number,
	pixels: Uint8Array | null,
): void => {
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
}

interface SmallPicture {
	texture: WebGLTexture
	framebuffer: WebGLFramebuffer
	width: number
	height: number
}

const createSmallPicture = (gl: WebGLRenderingContext, width: number): SmallPicture => {
	const height = width / ASPECT_RATIO
	const texture = createTexture(gl)
	setPixels(gl, width, height, null)
	const framebuffer = gl.createFramebuffer()
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
	gl.bindFramebuffer(gl.FRAMEBUFFER, null)

	return { texture, framebuffer, width, height }
}

export interface ProgressiveBlur {
	/**
	 * Blurs the picture on the canvas more and more toward the lyrics. The kept picture covers
	 * it with the given opacity.
	 */
	apply: (layoutMode: LayoutMode, keptOpacity: number) => void
	/** Keeps the picture on the canvas, below what is still visible of the one kept before. */
	keep: (keptOpacity: number) => void
}

/**
 * Works on the drawing buffer of the renderer itself. Copying the picture between canvases to
 * blur it took 22 steps, each of which browsers hand to another process.
 */
export const createProgressiveBlur = (
	gl: WebGLRenderingContext,
	width: number,
	height: number,
): ProgressiveBlur => {
	const shrinkProgram = createProgram(gl, SHRINK_SHADER)
	const mixProgram = createProgram(gl, MIX_SHADER)
	const blurProgram = createProgram(gl, BLUR_SHADER)
	const triangle = gl.createBuffer()
	gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
	const picture = createTexture(gl)
	const kept = createTexture(gl)
	const smallPictures = BLUR_LAYERS.map((layer) => createSmallPicture(gl, layer.width))
	const maskTextures = new Map<LayoutMode, WebGLTexture>()

	const getMasks = (layoutMode: LayoutMode): WebGLTexture => {
		const existing = maskTextures.get(layoutMode)
		if (existing) {
			return existing
		}

		const masks = createTexture(gl)
		setPixels(gl, width, height, createMaskPixels(layoutMode, width, height))
		maskTextures.set(layoutMode, masks)

		return masks
	}

	const copyPicture = (target: WebGLTexture) => {
		gl.bindTexture(gl.TEXTURE_2D, target)
		gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, width, height, 0)
	}

	const useProgram = (program: WebGLProgram) => {
		gl.useProgram(program)
		gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
		const position = gl.getAttribLocation(program, 'position')
		gl.enableVertexAttribArray(position)
		gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
	}

	const draw = (program: WebGLProgram, textures: Record<string, WebGLTexture>) => {
		for (const [unit, [name, texture]] of Object.entries(textures).entries()) {
			gl.activeTexture(gl.TEXTURE0 + unit)
			gl.bindTexture(gl.TEXTURE_2D, texture)
			gl.uniform1i(gl.getUniformLocation(program, name), unit)
		}
		gl.drawArrays(gl.TRIANGLES, 0, 3)
		// The renderer expects this one to be active.
		gl.activeTexture(gl.TEXTURE0)
	}

	const mixKept = (opacity: number) => {
		if (opacity > 0) {
			copyPicture(picture)
			useProgram(mixProgram)
			gl.uniform1f(gl.getUniformLocation(mixProgram, 'opacity'), opacity)
			draw(mixProgram, { picture, interrupted: kept })
		}
	}

	const shrink = () => {
		useProgram(shrinkProgram)
		let previous = picture
		for (const small of smallPictures) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, small.framebuffer)
			gl.viewport(0, 0, small.width, small.height)
			gl.uniform2f(gl.getUniformLocation(shrinkProgram, 'size'), small.width, small.height)
			draw(shrinkProgram, { picture: previous })
			previous = small.texture
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		gl.viewport(0, 0, width, height)
	}

	return {
		apply: (layoutMode, keptOpacity) => {
			mixKept(keptOpacity)
			const masks = getMasks(layoutMode)
			copyPicture(picture)
			shrink()
			useProgram(blurProgram)
			gl.uniform3fv(
				gl.getUniformLocation(blurProgram, 'widths'),
				smallPictures.map((small) => small.width),
			)
			draw(blurProgram, {
				picture,
				masks,
				...Object.fromEntries(
					smallPictures.map(({ texture }, index) => [`layer${index}`, texture]),
				),
			})
		},
		keep: (keptOpacity) => {
			mixKept(keptOpacity)
			copyPicture(kept)
		},
	}
}
