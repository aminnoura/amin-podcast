import { Alert, Platform } from 'react-native';

export function confirm(message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onConfirm();
    return;
  }
  Alert.alert(message, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export const confirmDelete = (message: string, onConfirm: () => void) => confirm(message, 'Delete', onConfirm);
