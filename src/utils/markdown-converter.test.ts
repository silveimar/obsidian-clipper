// @vitest-environment jsdom
import { describe, test, expect, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createMarkdownContent } from 'defuddle/full';
import { createMarkdown } from './markdown-converter';

const PAGE_URL = 'https://example.com/blog/post/';
const VIDEO_LABEL = 'A run from a start square to a goal';

const figureWithVideoAndStill = `<p>Before</p>
<figure><video controls src="/media/run.mp4" aria-label="${VIDEO_LABEL}" width="1312" height="814"></video> <img src="/media/run.png" alt="${VIDEO_LABEL}" width="1312" height="814"></figure>
<p>After</p>`;

describe('createMarkdown', () => {
	test('writes a video that shares a figure with its poster image as a markdown embed of the video file', () => {
		const markdown = createMarkdown(figureWithVideoAndStill, PAGE_URL);

		expect(createMarkdownContent(figureWithVideoAndStill, PAGE_URL)).not.toContain('run.mp4');
		expect(markdown).toBe(`Before\n\n![${VIDEO_LABEL}](https://example.com/media/run.mp4)\n\nAfter`);
	});

	test('drops the poster still when its alt matches the video aria-label', () => {
		const html = `<figure><video controls src="/media/run.mp4" aria-label="${VIDEO_LABEL}"></video><img src="/media/run.png" alt="${VIDEO_LABEL}"><img src="/media/other.png" alt="Other chart"></figure>`;

		const markdown = createMarkdown(html, PAGE_URL);

		expect(markdown).toContain(`![${VIDEO_LABEL}](https://example.com/media/run.mp4)`);
		expect(markdown).not.toContain('run.png');
		expect(markdown).toContain('other.png');
	});

	test('drops the only image of a figure that holds exactly one video', () => {
		const html = '<figure><video controls src="/media/run.mp4"></video><img src="/media/run.png" alt=""></figure>';

		expect(createMarkdown(html, PAGE_URL)).toBe('![](https://example.com/media/run.mp4)');
	});

	test('keeps unrelated images when a figure has several images and one video', () => {
		const html = '<figure><video controls src="/media/run.mp4" aria-label="Run"></video><img src="/media/one.png" alt="One"><img src="/media/two.png" alt="Two"></figure>';

		const markdown = createMarkdown(html, PAGE_URL);

		expect(markdown).toContain('![Run](https://example.com/media/run.mp4)');
		expect(markdown).toContain('one.png');
		expect(markdown).toContain('two.png');
	});

	test('uses the first source child when the video has no src attribute', () => {
		const html = '<p>Before</p><video controls><source src="/media/run.mp4" type="video/mp4"><source src="/media/run.webm" type="video/webm"></video><p>After</p>';

		expect(createMarkdown(html, PAGE_URL)).toBe('Before\n\n![](https://example.com/media/run.mp4)\n\nAfter');
	});

	test('writes a video outside any figure as a markdown embed', () => {
		const html = '<p>Before</p><video controls src="https://cdn.example.com/media/run.mp4" title="Demo"></video><p>After</p>';

		expect(createMarkdown(html, PAGE_URL)).toBe('Before\n\n![Demo](https://cdn.example.com/media/run.mp4)\n\nAfter');
	});

	test('keeps the figure caption after the video embed', () => {
		const html = '<figure><video controls src="/media/run.mp4"></video><img src="/media/run.png" alt="Run"><figcaption>Sessions earlier this year</figcaption></figure>';

		expect(createMarkdown(html, PAGE_URL)).toBe('![](https://example.com/media/run.mp4)\n\nSessions earlier this year');
	});

	test('leaves the video untouched when its source is not an http url', () => {
		const relativeWithoutBase = '<p>Before</p><video controls src="/media/run.mp4"></video><p>After</p>';
		const blobSource = '<p>Before</p><video controls src="blob:https://example.com/1"></video><p>After</p>';

		expect(createMarkdown(relativeWithoutBase, 'about:blank')).toBe(createMarkdownContent(relativeWithoutBase, 'about:blank'));
		expect(createMarkdown(blobSource, PAGE_URL)).toBe(createMarkdownContent(blobSource, PAGE_URL));
	});

	test('returns the same markdown as Defuddle when the html has no video', () => {
		const html = '<h2>Title</h2><figure><img src="/media/chart.png" alt="Chart"><figcaption>A chart</figcaption></figure><p>Text</p>';

		expect(createMarkdown(html, PAGE_URL)).toBe(createMarkdownContent(html, PAGE_URL));
	});

	test('gives the same result with a linkedom parser as the CLI and API use', () => {
		const linkedomParser = {
			parseFromString: (html: string) => parseHTML(html).document,
		};

		expect(createMarkdown(figureWithVideoAndStill, PAGE_URL, linkedomParser))
			.toBe(createMarkdown(figureWithVideoAndStill, PAGE_URL));
	});

	test('falls back to Defuddle output when the parser throws', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const brokenParser = {
			parseFromString: () => { throw new Error('parser failed'); },
		};

		try {
			expect(createMarkdown(figureWithVideoAndStill, PAGE_URL, brokenParser))
				.toBe(createMarkdownContent(figureWithVideoAndStill, PAGE_URL));
		} finally {
			errorSpy.mockRestore();
		}
	});
});
