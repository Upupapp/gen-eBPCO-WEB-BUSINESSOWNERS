import {
  buildRectification, rectificationProblem, heldValue, CitizenProfile,
  POSTAL_CODE,
  MeResponse, RectificationResult,
} from './citizen-profile';
import { CONTRACT_SAMPLES } from './contract-samples.fixture';

const held: CitizenProfile = {
  firstName: 'Juan', middleName: 'Santos', lastName: 'Dela Cruz',
  mobileNumber: '09171234567',
  street: 'Purok 3, Zone 2', barangay: 'Poblacion', city: 'Castilla',
  province: 'Sorsogon', postalCode: '4713',
  dateOfBirth: '1990-05-12', sex: 'Male', civilStatus: 'Married', nationality: 'Filipino',
};

const form = (over: Record<string, string> = {}) => ({
  firstName: held.firstName!, middleName: held.middleName!, lastName: held.lastName!,
  mobileNumber: held.mobileNumber!, street: held.street!, barangay: held.barangay!,
  city: held.city!, province: held.province!, postalCode: held.postalCode!,
  ...over,
});

/**
 * `null` and absent mean different things, and the difference is the feature.
 *
 * Absent leaves a field alone; null clears it. A citizen who typed a middle
 * name by mistake, or has none, must be able to remove it — a right to correct
 * that cannot remove is half a right. The backend break-checked this on their
 * side (treating null as absent fails a test there); these are the same
 * property asserted from the client.
 */
describe('Building a rectification', () => {
  it('sends nothing at all when nothing changed', () => {
    expect(buildRectification(held, form())).toEqual({});
  });

  it('sends ONLY the field that changed', () => {
    expect(buildRectification(held, form({ city: 'Sorsogon City' }))).toEqual({ city: 'Sorsogon City' });
  });

  it('CLEARS an emptied optional field with null, never by omitting it', () => {
    const patch = buildRectification(held, form({ middleName: '' }));
    // The distinction under test: `{}` would leave "Santos" in place for ever.
    expect(patch).toEqual({ middleName: null });
    expect('middleName' in patch).toBe(true);
    expect(patch.middleName).toBeNull();
  });

  it("never sends '' — the server's min(1) would reject it", () => {
    const patch = buildRectification(held, form({ street: '', barangay: '' }));
    expect(Object.values(patch)).not.toContain('');
    expect(patch).toEqual({ street: null, barangay: null });
  });

  it('does not send a clear for a field that was already not recorded', () => {
    const blank: CitizenProfile = { ...held, middleName: null, street: null };
    // Clearing nothing is not a correction, and would make every save a write.
    expect(buildRectification(blank, form({ middleName: '', street: '' }))).toEqual({});
  });

  it('refuses to blank a required field by omitting it rather than sending empty', () => {
    // An account needs a name. Emptying it is not a correction the server accepts,
    // so the patch must simply not carry it.
    expect(buildRectification(held, form({ firstName: '' }))).toEqual({});
  });

  it('trims, so a stray space is not mistaken for a change', () => {
    expect(buildRectification(held, form({ city: '  Castilla  ' }))).toEqual({});
  });
});

describe("The server's own rules, checked before the round trip", () => {
  it('a Philippine postal code is four digits', () => {
    // "An address the office cannot post to is worse than none, because it
    // gets acted on."
    expect(rectificationProblem({ postalCode: '4713' })).toBeNull();
    expect(rectificationProblem({ postalCode: '471' })).toMatch(/four digits/i);
    expect(rectificationProblem({ postalCode: '47134' })).toMatch(/four digits/i);
    expect(rectificationProblem({ postalCode: '47a3' })).toMatch(/four digits/i);
    // Clearing it is allowed — null is not a malformed code.
    expect(rectificationProblem({ postalCode: null })).toBeNull();
  });

  it('a mobile number may be written any Philippine way (standards round): 639XXXXXXXXX is no longer refused', () => {
    expect(rectificationProblem({ mobileNumber: '09171234567' })).toBeNull();
    expect(rectificationProblem({ mobileNumber: '+639171234567' })).toBeNull();
    expect(rectificationProblem({ mobileNumber: '639171234567' })).toBeNull();
    expect(rectificationProblem({ mobileNumber: '0917 123 4567' })).toBeNull();
    expect(rectificationProblem({ mobileNumber: '0917123456' })).toMatch(/0917 123 4567/);
    expect(rectificationProblem({ mobileNumber: '12345' })).toMatch(/Philippine mobile/);
  });

  it('sends a changed mobile as 09XXXXXXXXX, and the same number written another way is no change', () => {
    expect(buildRectification(held, form({ mobileNumber: '+63 917 000 0000' })).mobileNumber).toBe('09170000000');
    expect(buildRectification({ ...held, mobileNumber: '09171112222' }, form({ mobileNumber: '0917 111 2222' }))).toEqual({});
  });

  it('trims and collapses names but never re-cases them; a suffix can be set and cleared', () => {
    expect(buildRectification(held, form({ lastName: '  de la   Cruz ' })).lastName).toBe('de la Cruz');
    expect(buildRectification(held, form({ suffix: 'Jr.' })).suffix).toBe('Jr.');
    expect(buildRectification({ ...held, suffix: 'Jr.' }, form({ suffix: '' })).suffix).toBeNull();
  });

  it('the postal code pattern matches the server schema byte for byte', () => {
    expect(POSTAL_CODE.source).toBe('^[0-9]{4}$');
  });
});

describe('A value the office does not hold', () => {
  it('reads as "—" (the one empty value, standards round), never as an empty answer the citizen gave', () => {
    // Nobody has ever been asked for these fields. Rendering null as "left
    // empty" reports a decision the citizen was never offered.
    expect(heldValue(null)).toBe('—');
    expect(heldValue('')).toBe('—');
    expect(heldValue('Purok 3')).toBe('Purok 3');
  });
});

/**
 * Decoded against the backend's OWN recorded bytes, not against a shape we
 * invented. `me.applicant` and `me.rectify` are copied verbatim from
 * `contract/response-samples.json` on origin/main.
 *
 * These found a real defect in this client: the two /me responses have
 * DIFFERENT shapes, and one interface was typed for both. `GET /me` carries no
 * `mobileVerifiedAt` at all, so the old type declared a field that is simply
 * absent at runtime — and `undefined` would have rendered as a
 * verified-looking blank on the one screen where that matters.
 */
describe('The recorded /me bytes', () => {
  const meApplicant = CONTRACT_SAMPLES['me.applicant'].body as unknown as MeResponse;
  const meRectify = CONTRACT_SAMPLES['me.rectify'].body as unknown as RectificationResult;

  it('GET /me carries the identity fields and NO mobileVerifiedAt', () => {
    expect(meApplicant.email).toBe('maria.santos@example.ph');
    expect(meApplicant.kind).toBe('applicant');
    expect('mobileVerifiedAt' in meApplicant).toBe(false);
  });

  it('PATCH /me carries mobileVerifiedAt and the cleared flag, and NOT the identity fields', () => {
    expect('mobileVerificationCleared' in meRectify).toBe(true);
    expect(meRectify.mobileVerificationCleared).toBe(false);
    expect('email' in meRectify).toBe(false);
    expect('id' in meRectify).toBe(false);
  });

  it('uses the server field names — street, not address; postalCode, not zipCode', () => {
    expect(meRectify.street).toBe('12 Rizal Street');
    expect(meRectify.postalCode).toBe('4718');
    expect('address' in meRectify).toBe(false);
    expect('zipCode' in meRectify).toBe(false);
  });

  it('a null field in the recorded bytes reads as NOT RECORDED, never as blank', () => {
    // Every address field on GET /me is null in the sample: nobody has been
    // asked for one. That is the absence of a question, not an empty answer.
    expect(meApplicant.street).toBeNull();
    expect(heldValue(meApplicant.street)).toBe('—');
    expect(heldValue(meRectify.street)).toBe('12 Rizal Street');
  });

  it('a rectification against the recorded profile sends only what changed', () => {
    const patch = buildRectification(meRectify, {
      firstName: 'Maria Cristina', middleName: '', lastName: 'Santos',
      mobileNumber: '', street: '12 Rizal Street', barangay: 'Poblacion Uno',
      city: 'Castilla', province: 'Sorsogon', postalCode: '4718',
    });
    // middleName was already null — clearing nothing is not a correction.
    expect(patch).toEqual({});
  });
});
