// Public, credential-free messages. Never return the provider's raw error text.
function openAiPublicError(error) {
  const code = String(error.providerCode || '').toLowerCase();
  const status = Number(error.status) || null;
  let message = 'OpenAI non è disponibile al momento. Riprova tra poco.';
  if (['insufficient_quota', 'billing_hard_limit_reached', 'billing_not_active', 'usage_limit_reached'].includes(code)) {
    message = 'OpenAI ha rifiutato la richiesta per credito o limiti di spesa API. Controlla fatturazione e limiti del progetto su OpenAI Platform. L’abbonamento ChatGPT non include il credito API.';
  } else if (status === 401 || code === 'invalid_api_key' || code === 'openai_api_key_missing') {
    message = 'La chiave OpenAI manca o non è valida. Controllala in Importazioni e API.';
  } else if (status === 403 || code === 'model_not_found' || code === 'permission_denied') {
    message = 'La chiave o il progetto OpenAI non hanno accesso al modello richiesto. Controlla i permessi del progetto su OpenAI Platform.';
  } else if (code === 'rate_limit_exceeded' || status === 429) {
    message = 'OpenAI ha raggiunto il limite temporaneo di richieste. Attendi qualche istante e riprova.';
  } else if (error.isTimeout || ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)) {
    message = 'OpenAI non ha risposto entro il tempo previsto. Riprova tra poco.';
  } else if (!status) {
    message = 'Non riesco a raggiungere OpenAI. Controlla la connessione del computer e riprova.';
  }
  return {
    error: 'AI_PROVIDER_UNAVAILABLE',
    message,
    provider: 'openai',
    providerCode: error.providerCode || null,
    providerType: error.providerType || null,
    providerStatus: status,
  };
}
module.exports = { openAiPublicError };
