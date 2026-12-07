export function isFormSheetModal(routeParams?: object) {
  return routeParams && 'presentation' in routeParams
    ? routeParams.presentation === 'formSheet'
    : false;
}
