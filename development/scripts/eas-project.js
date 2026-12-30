/* eslint-disable onekey/no-raw-error */

// EAS CLI 27 build:view exposes app. Older build records use project or projectId.
function easProjectIdentifiers({ app, project, projectId }) {
  const owner = app?.ownerAccount?.name;
  const slug = app?.slug;
  const fullName = owner && slug ? `@${owner}/${slug}` : '';
  const unique = (values) => {
    const ids = values
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => value.trim());
    if (new Set(ids.map((id) => id.toLowerCase())).size > 1) {
      throw new Error('Conflicting EAS project identifiers');
    }
    return ids[0];
  };
  return {
    id: unique([app?.id, project?.id, projectId]),
    fullName: unique([fullName, project?.fullName]),
  };
}

module.exports = { easProjectIdentifiers };
