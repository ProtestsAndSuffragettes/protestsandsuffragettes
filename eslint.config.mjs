import ranWordPress from '@rocketsarenostalgic/quality-config/eslint/wordpress';

const browserDomGlobals = {
	Element: 'readonly',
	HTMLElement: 'readonly',
	HTMLImageElement: 'readonly',
	MutationObserver: 'readonly',
	Node: 'readonly',
	NodeFilter: 'readonly',
	document: 'readonly',
	getComputedStyle: 'readonly',
	requestAnimationFrame: 'readonly',
	window: 'readonly',
};

const disabledNodeGlobals = {
	Buffer: 'off',
	__dirname: 'off',
	__filename: 'off',
	exports: 'off',
	global: 'off',
	module: 'off',
	process: 'off',
	require: 'off',
};

const disabledBrowserGlobals = {
	document: 'off',
	localStorage: 'off',
	navigator: 'off',
	sessionStorage: 'off',
	window: 'off',
	wp: 'off',
};

export default [
	{
		ignores: [
			'node_modules/**',
			'styles/dist/**',
			'playwright-report/**',
			'test-results*/**',
			'.cache/**',
		],
	},
	...ranWordPress,
	{
		files: ['scripts/*.js'],
		languageOptions: {
			sourceType: 'script',
			globals: {
				...disabledNodeGlobals,
				...browserDomGlobals,
				wp: 'off',
			},
		},
		rules: {
			'jsdoc/require-jsdoc': [
				'error',
				{
					enableFixer: false,
					contexts: [
						'VariableDeclarator > ArrowFunctionExpression',
						'VariableDeclarator > FunctionExpression',
						'ExportDefaultDeclaration > ArrowFunctionExpression',
					],
					require: { FunctionDeclaration: true },
				},
			],
		},
	},
	{
		files: ['scripts/editor-blocks.js'],
		languageOptions: {
			globals: {
				wp: 'readonly',
			},
		},
	},
	{
		files: ['scripts/*.mjs'],
		languageOptions: {
			sourceType: 'module',
			globals: {
				...disabledBrowserGlobals,
			},
		},
		rules: {
			// Node CLI scripts report audit and handbook results to stdout/stderr.
			'no-console': 'off',
		},
	},
	{
		files: ['eslint.config.mjs', 'playwright.config.ts'],
		languageOptions: {
			sourceType: 'module',
			globals: {
				...disabledBrowserGlobals,
			},
		},
	},
	{
		files: ['tests/**/*.ts'],
		languageOptions: {
			sourceType: 'module',
			globals: {
				...browserDomGlobals,
				wp: 'readonly',
			},
		},
	},
];
