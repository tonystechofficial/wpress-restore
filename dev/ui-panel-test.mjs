// Clicks a backup's Restore button as a person does, after scrolling down to the list, and checks
// that what the click opens can be seen. The job panel sits at the top of the page, above the
// "Create a backup" and "Add a backup" boxes: on a laptop screen the list is a scroll away from it.
//   node dev/ui-panel-test.mjs <site> <user> <password> <backup name> [width] [height] [screenshot]
// Prints where the panel ended up; exit code 1 when its top is not on the screen. Cancels the
// restore it started, so the site is left as it was.
import { writeFileSync } from 'node:fs';
import { openChrome, sleep, until } from './chrome.mjs';

const [site, user, password, name, width = '1536', height = '730', screenshot = ''] = process.argv.slice(2);
const page = await openChrome(site, null, 9352);
const { send, run, go, logIn } = page;

try {
	await send('Emulation.setDeviceMetricsOverride', { width: Number(width), height: Number(height), deviceScaleFactor: 1, mobile: false });
	await logIn(user, password);
	await go(`${site}/wp-admin/tools.php?page=wpress-restore`);
	await until(async () => run(`document.querySelectorAll('#wpr-backups .button-primary').length > 0`), 10000, 'the backups list');

	// Scroll to the list, then press the mouse where the button is on the screen.
	const box = await run(`(() => {
		const row = [...document.querySelectorAll('#wpr-backups tr')].find((r) => r.innerText.includes(${JSON.stringify(name)}));
		const button = row && row.querySelector('.button-primary');
		if (!button) return null;
		button.scrollIntoView({ block: 'center' });
		const r = button.getBoundingClientRect();
		return { x: r.left + r.width / 2, y: r.top + r.height / 2, page: document.documentElement.scrollHeight };
	})()`);
	if (!box) throw new Error(`no Restore button for ${name}`);
	for (const type of ['mousePressed', 'mouseReleased']) {
		await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
	}
	await until(async () => run(`!document.getElementById('wpr-job').hidden`), 10000, 'the job panel');
	await sleep(1500); // Past any smooth scrolling.

	const seen = await run(`(() => {
		const panel = document.getElementById('wpr-job').getBoundingClientRect();
		const bar = document.getElementById('wpadminbar');
		return {
			panelTop: Math.round(panel.top),
			screenTop: bar ? Math.round(bar.getBoundingClientRect().bottom) : 0,
			screenBottom: innerHeight,
			restoreButtonsDisabled: [...document.querySelectorAll('#wpr-backups .button-primary')].every((b) => b.disabled),
			panelText: document.getElementById('wpr-job').innerText.split('\\n').filter(Boolean).slice(0, 2).join(' | '),
		};
	})()`);
	if (screenshot) {
		const { data } = await send('Page.captureScreenshot', { format: 'png' });
		writeFileSync(screenshot, Buffer.from(data, 'base64'));
	}
	const visible = seen.panelTop >= seen.screenTop && seen.panelTop < seen.screenBottom;
	console.log(`screen ${width}x${height}, page ${box.page} px tall`);
	console.log(`panel top at ${seen.panelTop} px; the screen shows ${seen.screenTop} to ${seen.screenBottom} px`);
	console.log(`panel: ${seen.panelText}`);
	console.log(`Restore buttons disabled after the click: ${seen.restoreButtonsDisabled}`);
	console.log(visible ? 'PASS: the panel is on the screen' : 'FAIL: the panel opened off the screen');
	if (!visible) process.exitCode = 1;

	// Leave the site as it was.
	await until(async () => run(`[...document.querySelectorAll('#wpr-job button')].some((b) => b.innerText === 'Cancel')`), 120000, 'the Cancel button');
	await run(`[...document.querySelectorAll('#wpr-job button')].find((b) => b.innerText === 'Cancel').click(); true`);
	await until(async () => run(`document.getElementById('wpr-job').hidden`), 30000, 'the cancel');
} catch (error) {
	console.log('ERROR:', error.message);
	process.exitCode = 1;
} finally {
	if (page.problems.length) console.log('script errors on the page:', page.problems);
	await page.close();
}
