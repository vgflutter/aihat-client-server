function getInternalErrorDetails(error) {
  return error?.response?.data || error?.message || String(error);
}

function internalErrorBody(publicError, error) {
  const body = { error: publicError };

  if (process.env.NODE_ENV === 'development') {
    body.details = getInternalErrorDetails(error);
  }

  return body;
}

module.exports = {
  getInternalErrorDetails,
  internalErrorBody,
};
