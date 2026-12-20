import { createMarkdownContent } from 'defuddle/full';
import type { DocumentParser } from '../api';

const VIDEO_TAG = /<video[\s>]/i;

function resolveParser(parser?: DocumentParser): DocumentParser | undefined {
	if (parser) return parser;
	if (typeof DOMParser !== 'undefined') return new DOMParser();
	return undefined;
}

function toAbsoluteUrl(value: string, baseUrl: string): string {
	try {
		return new URL(value, baseUrl).href;
	} catch {
		return value;
	}
}

function getVideoUrl(video: Element, baseUrl: string): string | undefined {
	const src = video.getAttribute('src') || video.querySelector('source[src]')?.getAttribute('src');
	if (!src) return undefined;
	const absolute = toAbsoluteUrl(src, baseUrl);
	return /^https?:\/\//i.test(absolute) ? absolute : undefined;
}

function isStillOfVideo(image: Element, videos: Element[], imageCount: number): boolean {
	const alt = (image.getAttribute('alt') || '').trim();
	if (alt && videos.some(video => (video.getAttribute('aria-label') || '').trim() === alt)) {
		return true;
	}
	return videos.length === 1 && imageCount === 1;
}

function removeVideoStills(doc: Document): void {
	const figures = Array.from(doc.querySelectorAll('figure'))
		.filter(figure => figure.querySelector('video') && !figure.querySelector('figure'));

	for (const figure of figures) {
		const videos = Array.from(figure.querySelectorAll('video'));
		const images = Array.from(figure.querySelectorAll('img'));
		for (const image of images) {
			if (isStillOfVideo(image, videos, images.length)) {
				image.remove();
			}
		}
	}
}

function replaceVideosWithEmbeds(html: string, baseUrl: string, parser: DocumentParser): string {
	const doc: Document = parser.parseFromString(`<html><body>${html}</body></html>`, 'text/html');
	removeVideoStills(doc);

	for (const video of Array.from(doc.querySelectorAll('video'))) {
		const videoUrl = getVideoUrl(video, baseUrl);
		if (!videoUrl) continue;

		const embed = doc.createElement('img');
		embed.setAttribute('src', videoUrl);
		embed.setAttribute('alt', video.getAttribute('aria-label') || video.getAttribute('title') || '');
		video.replaceWith(embed);
	}

	return doc.body.innerHTML;
}

export function createMarkdown(html: string, url: string, parser?: DocumentParser): string {
	if (!VIDEO_TAG.test(html)) {
		return createMarkdownContent(html, url);
	}

	const resolvedParser = resolveParser(parser);
	if (!resolvedParser) {
		return createMarkdownContent(html, url);
	}

	let prepared = html;
	try {
		prepared = replaceVideosWithEmbeds(html, url, resolvedParser);
	} catch (error) {
		console.error('Error replacing videos with embeds:', error);
	}

	return createMarkdownContent(prepared, url);
}
