export class PasskeyError extends Error {}

function supported() {
  return (
    typeof PublicKeyCredential !== 'undefined' &&
    'parseCreationOptionsFromJSON' in PublicKeyCredential
  );
}

async function ceremony<T>(run: () => Promise<T>) {
  if (!supported()) throw new PasskeyError('WEBAUTHN_UNSUPPORTED');
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === 'NotAllowedError' || error.name === 'AbortError')
    ) {
      throw new PasskeyError('CEREMONY_ABORTED');
    }
    if (error instanceof DOMException && error.name === 'InvalidStateError') {
      throw new PasskeyError('PASSKEY_ALREADY_REGISTERED');
    }
    throw error;
  }
}

export function createPasskey(options: PublicKeyCredentialCreationOptionsJSON) {
  return ceremony(async () => {
    const credential = (await navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
    })) as PublicKeyCredential;
    const json = credential.toJSON() as RegistrationResponseJSON;
    return {
      id: json.id,
      rawId: json.rawId,
      type: 'public-key' as const,
      clientExtensionResults: {},
      response: {
        attestationObject: json.response.attestationObject,
        clientDataJSON: json.response.clientDataJSON,
        transports: json.response.transports,
      },
    };
  });
}

export function getPasskey(options: PublicKeyCredentialRequestOptionsJSON) {
  return ceremony(async () => {
    const credential = (await navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
    })) as PublicKeyCredential;
    const json = credential.toJSON() as AuthenticationResponseJSON;
    return {
      id: json.id,
      rawId: json.rawId,
      type: 'public-key' as const,
      clientExtensionResults: {},
      response: {
        authenticatorData: json.response.authenticatorData,
        clientDataJSON: json.response.clientDataJSON,
        signature: json.response.signature,
        userHandle: json.response.userHandle,
      },
    };
  });
}
