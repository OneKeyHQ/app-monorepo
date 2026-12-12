// cspell:words tronlinkoutside

export function isJustLendTronLinkHandoff({
  documentUrl,
  navigationUrl,
}: {
  documentUrl: string;
  navigationUrl: string;
}) {
  if (!navigationUrl.startsWith('tronlinkoutside://pull.activity?')) {
    return false;
  }

  try {
    const page = new URL(documentUrl);
    const navigation = new URL(navigationUrl);
    return (
      page.origin === 'https://app.justlend.org' &&
      navigation.searchParams.has('param')
    );
  } catch {
    return false;
  }
}
