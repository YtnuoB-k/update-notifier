import process from 'node:process';
import fs from 'node:fs';
import test from 'ava';
import esmock from 'esmock';

const generateSettings = (options = {}) => ({
	pkg: {
		name: 'update-notifier-tester',
		version: '0.0.2',
	},
	distTag: options.distTag,
});

let argv;
let configstorePaths;

test.beforeEach(() => {
	// Prevents NODE_ENV 'test' default behavior which disables `update-notifier`
	process.env.NODE_ENV = 'ava-test';

	argv = [...process.argv];
	configstorePaths = [];
});

test.afterEach(() => {
	delete process.env.NO_UPDATE_NOTIFIER;
	process.argv = argv;

	setTimeout(() => {
		for (const configstorePath of configstorePaths) {
			try {
				fs.unlinkSync(configstorePath);
			} catch {}
		}
	}, 10_000);
});

const trackConfigstore = notifier => {
	if (notifier.config) {
		configstorePaths.push(notifier.config.path);
	}

	return notifier;
};

test('fetch info', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	trackConfigstore(updateNotifier(generateSettings()));
	const update = await trackConfigstore(updateNotifier(generateSettings())).fetchInfo();
	console.log(update);
	t.is(update.latest, '0.0.2');
});

test('fetch info with dist-tag', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	trackConfigstore(updateNotifier(generateSettings()));
	const update = await trackConfigstore(updateNotifier(generateSettings({distTag: '0.0.3-rc1'}))).fetchInfo();
	t.is(update.latest, '0.0.3-rc1');
});

test('don\'t initialize configStore when NO_UPDATE_NOTIFIER is set', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	trackConfigstore(updateNotifier(generateSettings()));
	process.env.NO_UPDATE_NOTIFIER = '1';
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});

test('don\'t initialize configStore when --no-update-notifier is set', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	trackConfigstore(updateNotifier(generateSettings()));
	process.argv.push('--no-update-notifier');
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});

test('check uses cached update and clears it', async t => {
	const {default: MockedUpdateNotifier} = await esmock('../update-notifier.js', undefined, {'is-in-ci': false});
	const notifier = trackConfigstore(new MockedUpdateNotifier({
		...generateSettings(),
		updateCheckInterval: Number.POSITIVE_INFINITY,
	}));

	notifier.config.set('update', {
		current: '0.0.1',
		latest: '1.0.0',
		type: 'major',
		name: 'update-notifier-tester',
	});

	notifier.check();

	t.like(notifier.update, {
		current: '0.0.2',
		latest: '1.0.0',
		type: 'major',
		name: 'update-notifier-tester',
	});
	t.is(notifier.config.get('update'), undefined);
});

test('check spawns background update checker after interval expires', async t => {
	const spawnCalls = [];
	const {default: MockedUpdateNotifier} = await esmock('../update-notifier.js', {
		'node:child_process': {
			spawn(...arguments_) {
				spawnCalls.push(arguments_);

				return {
					unref() {},
				};
			},
		},
	}, {'is-in-ci': false});

	const notifier = trackConfigstore(new MockedUpdateNotifier({
		...generateSettings(),
		updateCheckInterval: 0,
	}));

	notifier.check();

	t.is(spawnCalls.length, 1);
	t.is(spawnCalls[0][0], process.execPath);
	t.true(spawnCalls[0][1][0].endsWith('check.js'));
	t.like(JSON.parse(spawnCalls[0][1][1]), {
		...generateSettings(),
		distTag: 'latest',
	});
	t.like(spawnCalls[0][2], {
		detached: true,
		stdio: 'ignore',
	});
});

test('don\'t initialize configStore when NODE_ENV === "test"', async t => {
	process.env.NODE_ENV = 'test';
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});
