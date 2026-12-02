import { Alert } from '@onekeyhq/components';

interface ISwapProErrorAlertProps {
  type?: 'warning' | 'critical';
  title?: string;
  message?: string;
}

const SwapProErrorAlert = ({
  type = 'critical',
  title,
  message,
}: ISwapProErrorAlertProps) => {
  if (!title && !message) {
    return null;
  }
  return <Alert type={type} title={title} description={message} />;
};

export default SwapProErrorAlert;
