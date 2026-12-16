import { render } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { KeyboardAvoider } from './keyboard-avoider';

/**
 * Task 10, risk R1.
 *
 * These assertions look trivial and are not. The bug they guard against is
 * writing `Platform.OS === 'ios' ? 'padding' : 'height'`, which is the idiom
 * most React Native code uses and which is wrong under Android's mandatory
 * edge-to-edge: the window does not resize for the keyboard, so the Android
 * branch is the one that has to work hardest, and `height` is not a value
 * Expo documents.
 *
 * A test is worth having because this whole suite runs under `jest-expo/ios`
 * and `mobile-ci.yml` never builds an Android binary. A platform branch
 * introduced here would be invisible to every other check in the project
 * until someone held an Android phone.
 *
 * ## Why these assert on rendered style, not on the `behavior` prop
 *
 * `behavior` is consumed by `KeyboardAvoidingView` and never reaches the host
 * view, so `root.props.behavior` is `undefined` - an assertion on it
 * would pass for the wrong reason if the value were inverted. RNTL 14 also
 * removed `UNSAFE_getByType`, so the composite element is not reachable.
 *
 * What *is* observable is the style the component computes, and it happens to
 * discriminate exactly the mistake worth catching. Measured on this RN
 * version:
 *
 *   behavior="padding"   ->  [{ flex: 1 }, { paddingBottom: 0 }]
 *   behavior="height"    ->  { flex: 1 }
 *   behavior="position"  ->  { flex: 1 }
 *   no behavior          ->  { flex: 1 }
 *
 * So a `paddingBottom` entry is present under `padding` and under nothing
 * else. Asserting it is a real behavioural check, not a restatement of the
 * source.
 */
describe('KeyboardAvoider', () => {
  it('computes bottom padding, which only behavior="padding" does', async () => {
    const view = await render(
      <KeyboardAvoider>
        <Text>field</Text>
      </KeyboardAvoider>,
    );

    expect(rootStyle(view)).toHaveProperty('paddingBottom');
  });

  it('behaves the same on Android as on iOS', async () => {
    const original = Platform.OS;

    try {
      for (const os of ['ios', 'android'] as const) {
        // The suite runs under jest-expo/ios, so Android is only reachable by
        // overriding this. Platform.OS is a plain property on the mocked
        // module, which is what makes the override possible.
        Object.defineProperty(Platform, 'OS', { value: os, writable: true });

        const view = await render(
          <KeyboardAvoider>
            <Text>field</Text>
          </KeyboardAvoider>,
        );

        expect(rootStyle(view)).toHaveProperty('paddingBottom');
      }
    } finally {
      Object.defineProperty(Platform, 'OS', {
        value: original,
        writable: true,
      });
    }
  });

  it('fills its parent, so a wrapped scroll view still gets its height', async () => {
    const view = await render(
      <KeyboardAvoider>
        <Text>field</Text>
      </KeyboardAvoider>,
    );

    expect(rootStyle(view)).toMatchObject({ flex: 1 });
  });

  it('renders its children', async () => {
    const view = await render(
      <KeyboardAvoider>
        <Text>field</Text>
      </KeyboardAvoider>,
    );

    expect(view.getByText('field')).toBeTruthy();
  });
});

/** The rendered host view's style, flattened. Throws rather than returning a
 *  silently-empty object, so a detached render fails loudly. */
function rootStyle(view: {
  root: { props: { style?: unknown } } | null;
}): Record<string, unknown> {
  if (view.root === null) {
    throw new Error('nothing rendered');
  }
  return flattenStyle(view.root.props.style);
}

/** Flattens RN's nested style arrays, so assertions ignore the nesting. */
function flattenStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, part) => ({ ...acc, ...flattenStyle(part) }),
      {},
    );
  }
  return typeof style === 'object' && style !== null
    ? (style as Record<string, unknown>)
    : {};
}
