/**
 * Asks the browser for a picture of the current tab. Browsers only allow this shortly after a
 * click or key press, so call it before awaiting anything.
 */
export function requestScreen(): Promise<MediaStream> | null {
	if (!navigator.mediaDevices?.getDisplayMedia) return null;
	const options = {
		video: { displaySurface: 'browser' },
		audio: false,
		preferCurrentTab: true,
		selfBrowserSurface: 'include'
	};
	const request = navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions);
	request.catch(() => {}); // Handled in takeScreenshot, but possibly only after a tick.
	return request;
}

export async function takeScreenshot(request: Promise<MediaStream> | null): Promise<Blob | null> {
	const stream = await request?.catch(() => null);
	const canvas = stream ? await fromStream(stream).catch(() => null) : null;
	return toBlob(canvas ?? (await fromDom().catch(() => null)));
}

async function fromStream(stream: MediaStream): Promise<HTMLCanvasElement> {
	// Browsers may not deliver a single frame while nothing on the page changes, so change a pixel.
	const pixel = document.createElement('div');
	pixel.style.cssText = 'position: fixed; top: 0; left: 0; width: 1px; height: 1px';
	document.documentElement.append(pixel);
	pixel.animate({ background: ['#00000003', '#00000008'] }, { duration: 200, iterations: Infinity });
	try {
		const video = document.createElement('video');
		video.muted = true;
		video.playsInline = true;
		video.srcObject = stream;
		await Promise.race([
			video.play(),
			wait(3000).then(() => {
				throw new Error('No frame arrived');
			})
		]);
		// The first frames can still show the page as it was behind the browser's own prompt.
		await wait(250);
		const canvas = document.createElement('canvas');
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		if (!canvas.width) throw new Error('The capture is empty');
		canvas.getContext('2d')!.drawImage(video, 0, 0);
		return canvas;
	} finally {
		pixel.remove();
		for (const track of stream.getTracks()) track.stop();
	}
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The library that draws the page. Only needed when there is no screen capture. */
export const loadPainter = () => import('modern-screenshot');

/** Redraws the visible part of the page from the DOM, for when there is no screen capture. */
async function fromDom(): Promise<HTMLCanvasElement> {
	const { domToCanvas } = await loadPainter();
	const page = document.documentElement;
	const background = [document.body, page]
		.map((element) => getComputedStyle(element).backgroundColor)
		.find((color) => color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent');
	return domToCanvas(page, {
		width: innerWidth,
		height: innerHeight,
		scale: Math.min(devicePixelRatio, 2),
		backgroundColor: background ?? '#ffffff',
		// Shifts the page to its scroll position while fixed elements stay where they are.
		style: { position: 'relative', top: `${-scrollY}px`, left: `${-scrollX}px`, overflow: 'visible' },
		filter: (node) => !(node instanceof Element && node.localName === 'errata-dialog'),
		// Copies keep their ticks, but only attributes make it into the picture.
		onCloneEachNode: (copy) => {
			if (copy instanceof HTMLInputElement) copy.toggleAttribute('checked', copy.checked);
		},
		timeout: 5000
	});
}

const toBlob = (canvas: HTMLCanvasElement | null) =>
	new Promise<Blob | null>((resolve) => {
		if (canvas) canvas.toBlob(resolve, 'image/webp', 0.92);
		else resolve(null);
	});
