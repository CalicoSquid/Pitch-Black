import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const TIMER_APIS = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame']
const TIMER_MESSAGE = 'Use worldClock (or realClock for Web Audio cleanup); scene frames use requestSceneFrame.'

export default defineConfig([
  globalIgnores(['dist', '.perf-tools', 'test-results', 'playwright-report']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // The world runs on one clock (src/world/worldClock.ts) so it can be
    // recorded frame by frame. Use worldClock, or realClock for Web Audio
    // housekeeping and real input timing.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/world/worldClock.ts'],
    rules: {
      'no-restricted-properties': ['error',
        { object: 'performance', property: 'now', message: 'Use worldClock.now() (or realClock.now() for real input/CPU timing).' },
        { object: 'Date', property: 'now', message: 'Use worldClock.wallNow().' },
        ...TIMER_APIS.map((property) => ({ object: 'window', property, message: TIMER_MESSAGE })),
      ],
      'no-restricted-globals': ['error', ...TIMER_APIS.map((name) => ({ name, message: TIMER_MESSAGE }))],
      'no-restricted-syntax': ['error',
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Use worldClock.wallDate().' },
      ],
    },
  },
])
