import type { ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions, type TextInputInstance, type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { MiniPlayer } from '@/components/mini-player';
import { online } from '@/lib/device';
import { useTheme } from '@/lib/theme';

type ScreenProps = {
  children: ReactNode;
  /** Set on tabs, which have no other header. */
  title?: string;
  /** Beside the title. */
  action?: ReactNode;
  /** Stays in view at the bottom. */
  footer?: ReactNode;
  /** The episode that this screen already has a player for. */
  playerFor?: string;
};

export function Screen({ children, title, action, footer, playerFor }: ScreenProps) {
  const theme = useTheme();
  const isOnline = online.use();
  return (
    <SafeAreaView
      edges={title ? ['top', 'left', 'right'] : ['bottom', 'left', 'right']}
      style={[styles.fill, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={title ? 0 : 96}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {title && (
            <View style={styles.top}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
                {title}
              </Text>
              {action}
            </View>
          )}
          {!isOnline && (
            <Banner icon="offline">You are offline. What is saved on this device still works.</Banner>
          )}
          {children}
        </ScrollView>
        <MiniPlayer except={playerFor} />
        {footer && (
          <View style={[styles.footer, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.footerContent}>{footer}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  /** For screen readers, when the title is not enough. */
  label?: string;
};

export function Button({ title, onPress, kind = 'secondary', icon, disabled, busy, selected, label }: ButtonProps) {
  const theme = useTheme();
  const filled = kind === 'primary' || selected;
  const color = filled ? theme.onAccent : kind === 'danger' ? theme.danger : theme.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: disabled || busy, busy, selected }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: filled ? theme.accent : kind === 'danger' ? theme.dangerSoft : theme.soft },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={color} /> : icon && <Icon name={icon} color={color} size={19} />}
      {!busy && <Text style={[styles.buttonText, { color }]}>{title}</Text>}
    </Pressable>
  );
}

type IconButtonProps = {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** A few characters under or instead of nothing, such as "1.5×". */
  text?: string;
  selected?: boolean;
  disabled?: boolean;
  busy?: boolean;
  danger?: boolean;
};

export function IconButton({ icon, label, onPress, text, selected, disabled, busy, danger }: IconButtonProps) {
  const theme = useTheme();
  const color = danger ? theme.danger : selected ? theme.accent : theme.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy, selected }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        selected && { backgroundColor: theme.soft },
        { opacity: disabled ? 0.35 : pressed ? 0.6 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={color} size="small" /> : <Icon name={icon} color={color} />}
      {text && <Text style={[styles.iconText, { color }]}>{text}</Text>}
    </Pressable>
  );
}

/** One of several choices, small enough to sit in a line. */
export function Chip({ title, onPress, selected, label, icon }: { title: string; onPress: () => void; selected?: boolean; label?: string; icon?: IconName }) {
  const theme = useTheme();
  const color = selected ? theme.onAccent : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: selected ? theme.accent : theme.card, borderColor: selected ? theme.accent : theme.border },
        pressed && styles.pressed,
      ]}>
      {icon && <Icon name={icon} color={color} size={16} />}
      <Text style={[styles.chipText, { color }]}>{title}</Text>
    </Pressable>
  );
}

/** Chips in one line that scrolls sideways when it is too long. */
export const ChipLine = ({ children }: { children: ReactNode }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipLine} contentContainerStyle={styles.chips}>
    {children}
  </ScrollView>
);

/** Parts of one screen, one shown at a time. */
export function Segments<T extends string>({ items, value, onChange }: { items: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  const theme = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.segments, { backgroundColor: theme.soft }]}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(item.value)}
            style={[styles.segment, selected && { backgroundColor: theme.card }]}>
            <Text style={[styles.segmentText, { color: selected ? theme.text : theme.muted }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type FieldProps = TextInputProps & { label: string; persian?: boolean; icon?: IconName; hideLabel?: boolean; ref?: React.Ref<TextInputInstance> };

export function Field({ label, persian, icon, hideLabel, style, ref, ...props }: FieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      {!icon && !hideLabel && <Text style={[styles.label, { color: theme.muted }]}>{label}</Text>}
      <View>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={theme.muted}
          placeholder={icon ? label : undefined}
          {...props}
          style={[
            styles.input,
            { color: theme.text, backgroundColor: theme.card, borderColor: theme.border },
            persian && styles.persian,
            icon && styles.withIcon,
            style,
          ]}
        />
        {icon && (
          <View pointerEvents="none" style={styles.fieldIcon}>
            <Icon name={icon} color={theme.muted} size={19} />
          </View>
        )}
      </View>
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{children}</View>;
}

export function Heading({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>
      {children}
    </Text>
  );
}

export function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  const theme = useTheme();
  return (
    <Text role={error ? 'alert' : undefined} style={[styles.note, { color: error ? theme.danger : theme.muted }]}>
      {children}
    </Text>
  );
}

export function Banner({ icon, children, action }: { icon: IconName; children: ReactNode; action?: ReactNode }) {
  const theme = useTheme();
  return (
    <View role="status" style={[styles.banner, { backgroundColor: theme.warningSoft }]}>
      <Icon name={icon} color={theme.warning} size={20} />
      <Text style={[styles.bannerText, { color: theme.warning }]}>{children}</Text>
      {action}
    </View>
  );
}

/** Shown where a list is still empty. */
export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: theme.soft }]}>
        <Icon name={icon} color={theme.accent} size={30} />
      </View>
      <Text style={[styles.emptyTitle, { color: theme.text }]}>{title}</Text>
      {children}
    </View>
  );
}

/** `quiet`: a thin line, not announced to screen readers. */
export function Progress({ value, quiet }: { value: number; quiet?: boolean }) {
  const theme = useTheme();
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  const height = quiet ? 4 : 8;
  return (
    <View
      {...(quiet
        ? { 'aria-hidden': true }
        : { accessibilityRole: 'progressbar', accessibilityLabel: 'Progress', accessibilityValue: { min: 0, max: 100, now: percent } })}
      style={[styles.track, { backgroundColor: theme.border, height }]}>
      <View style={{ backgroundColor: theme.accent, width: `${percent}%`, height, borderRadius: 4 }} />
    </View>
  );
}

type SheetProps = {
  children: ReactNode;
  onClose: () => void;
  title?: string;
  /** For forms: a tap beside the sheet must not lose what was typed. */
  keepOpen?: boolean;
};

/** Slides up from the bottom of a phone, or opens in the middle of a wide window. */
export function Sheet({ children, onClose, title, keepOpen }: SheetProps) {
  const theme = useTheme();
  const wide = useWindowDimensions().width >= 600;
  return (
    <Modal transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.backdrop, wide && styles.middle]}>
        <Pressable aria-hidden focusable={false} style={StyleSheet.absoluteFill} onPress={keepOpen ? undefined : onClose} />
        <SafeAreaView edges={['bottom']} style={[styles.sheet, wide ? styles.sheetWide : styles.sheetPhone, { backgroundColor: theme.background }]}>
          <View style={styles.sheetTop}>
            <Text accessibilityRole="header" style={[styles.sheetTitle, { color: theme.text }]}>
              {title}
            </Text>
            <IconButton icon="close" label="Close" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type ActionProps = { icon: IconName; title: string; detail?: string; onPress: () => void; danger?: boolean; busy?: boolean; disabled?: boolean };

/** A line in a menu. */
export function Action({ icon, title, detail, onPress, danger, busy, disabled }: ActionProps) {
  const theme = useTheme();
  const color = danger ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}>
      {busy ? <ActivityIndicator color={color} size="small" /> : <Icon name={icon} color={danger ? theme.danger : theme.accent} />}
      <View style={styles.actionText}>
        <Text style={[styles.actionTitle, { color }]}>{title}</Text>
        {detail && <Text style={{ color: theme.muted }}>{detail}</Text>}
      </View>
    </Pressable>
  );
}

export const Row = ({ children }: { children: ReactNode }) => <View style={styles.row}>{children}</View>;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 16, width: '100%', maxWidth: 760, alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  title: { fontSize: 30, fontWeight: '700', letterSpacing: -0.5 },
  footer: { borderTopWidth: 1 },
  footerContent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
  button: {
    minHeight: 46, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, flexDirection: 'row', gap: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  iconButton: {
    minWidth: 44, minHeight: 44, paddingHorizontal: 10, borderRadius: 22, flexDirection: 'row', gap: 6,
    alignItems: 'center', justifyContent: 'center',
  },
  iconText: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 15, fontWeight: '500' },
  chipLine: { flexGrow: 0, marginHorizontal: -16 },
  chips: { gap: 8, paddingHorizontal: 16 },
  pressed: { opacity: 0.7 },
  segments: { flexDirection: 'row', padding: 4, borderRadius: 14 },
  segment: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 15, fontWeight: '600' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16 },
  withIcon: { paddingLeft: 42 },
  fieldIcon: { position: 'absolute', left: 13, top: 0, bottom: 0, justifyContent: 'center' },
  persian: { writingDirection: 'rtl', textAlign: 'right', fontSize: 18, lineHeight: 34 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  heading: { fontSize: 19, fontWeight: '700', marginTop: 8 },
  note: { fontSize: 15, lineHeight: 22 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  bannerText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 32, paddingHorizontal: 16 },
  emptyIcon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  track: { borderRadius: 4, overflow: 'hidden' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  middle: { justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxHeight: '88%', alignSelf: 'center' },
  sheetPhone: { borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  sheetWide: { borderRadius: 18, maxWidth: 480 },
  sheetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 10, paddingTop: 10 },
  sheetTitle: { fontSize: 18, fontWeight: '700', flex: 1 },
  sheetContent: { padding: 20, paddingTop: 8, gap: 16 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  actionText: { flex: 1, gap: 2 },
  actionTitle: { fontSize: 16, fontWeight: '500' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
