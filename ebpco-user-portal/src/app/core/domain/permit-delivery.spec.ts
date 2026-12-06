import {
  DeliveryAddressForm, DeliveryView, addressFromDelivery, addressFromProfile, blankDeliveryAddress, deliveryAddressLine,
  deliveryAddressProblem, deliveryChoiceRequest, deliveryStatusText, formatDay, isInsideLgu,
} from './permit-delivery';
import { UserAccount } from './user.model';
import { setLguState } from '../lgu/lgu-state';
import { SAMPLE_LGU, clearLgu, installSampleLgu } from '../lgu/lgu-settings.testing';

// "Inside the municipality" is the loaded LGU's own (standards round, ED-15):
// the suite loads the sample LGU, at file scope so every describe has it.
beforeEach(() => installSampleLgu());
afterEach(() => clearLgu());

const GOOD: DeliveryAddressForm = {
  recipientName: 'Juan Dela Cruz', recipientMobile: '0917 123 4567', addressLine: 'Purok 3, Rizal St.',
  barangay: 'Poblacion', city: 'San Jose', province: 'Batangas', postalCode: '', landmark: '',
};

function delivery(over: Partial<DeliveryView> = {}): DeliveryView {
  return {
    status: 'requested', recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Purok 3, Rizal St.',
    barangay: 'Poblacion', city: 'San Jose', province: 'Batangas', postalCode: '4227', landmark: 'Beside the chapel',
    requestedAt: '2026-11-03T01:00:00.000Z', courier: null, trackingNumber: null, sentOn: null, deliveredOn: null,
    proofReference: null, receivedAt: null, closedAt: null, closeNote: null, returnedAt: null, returnReason: null,
    closableFrom: null, ...over,
  };
}

/** The server's `addressProblem` (delivery.service.ts), mirrored so the citizen is told before a round trip. */
describe('deliveryAddressProblem — the server’s own rules', () => {
  it('accepts a full address, the mobile written with spaces or dashes, and no ZIP code', () => {
    expect(deliveryAddressProblem(GOOD)).toBeNull();
    expect(deliveryAddressProblem({ ...GOOD, recipientMobile: '0917-123-4567' })).toBeNull();
    expect(deliveryAddressProblem({ ...GOOD, recipientMobile: '+639171234567' })).toBeNull();
  });

  it('says what is missing, in the server’s words', () => {
    expect(deliveryAddressProblem({ ...GOOD, recipientName: 'J' })).toBe('Give the name of whoever will receive the permit.');
    expect(deliveryAddressProblem({ ...GOOD, recipientMobile: '12345' }))
      .toBe('Give a mobile number the courier can call, like 0917 123 4567.');
    // Any Philippine shape is a number (standards round): 639XXXXXXXXX too.
    expect(deliveryAddressProblem({ ...GOOD, recipientMobile: '639171234567' })).toBeNull();
    expect(deliveryAddressProblem({ ...GOOD, addressLine: ' 1 ' })).toBe('Give the house number and street, or the purok.');
    for (const key of ['barangay', 'city', 'province'] as const) {
      expect(deliveryAddressProblem({ ...GOOD, [key]: '  ' })).toBe('Give the barangay, city or municipality, and province.');
    }
    expect(deliveryAddressProblem({ ...GOOD, postalCode: '471' })).toBe('A Philippine ZIP code is four digits.');
    expect(deliveryAddressProblem({ ...GOOD, postalCode: '4227' })).toBeNull();
    // Inside the LGU the barangay is one of its list (ED-15); its case does not matter.
    expect(deliveryAddressProblem({ ...GOOD, barangay: 'Nowhere' })).toBe("Choose the barangay from the list of San Jose's barangays.");
    expect(deliveryAddressProblem({ ...GOOD, barangay: 'poblacion' })).toBeNull();
    expect(deliveryAddressProblem({ ...GOOD, barangay: 'Nowhere', city: 'Riverside City' })).toBeNull();
  });

  it("checks the barangay only inside the loaded LGU's own municipality, however its name is written", () => {
    for (const city of ['San Jose', ' san  jose ', 'Municipality of San Jose']) expect(isInsideLgu(city)).toBe(true);
    for (const city of ['San Jose del Monte', 'Riverside', '', null]) expect(isInsideLgu(city)).toBe(false);
    // A city also reads as "X City" and "City of X".
    setLguState({ ...SAMPLE_LGU, lgu: { ...SAMPLE_LGU.lgu!, name: 'City of Riverside', kind: 'city', officialName: 'City of Riverside' } });
    for (const city of ['Riverside City', 'City of Riverside', 'riverside']) expect(isInsideLgu(city)).toBe(true);
    // No LGU loaded: nothing is refused on a list that is not there yet.
    clearLgu();
    expect(isInsideLgu('San Jose')).toBe(false);
    expect(deliveryAddressProblem({ ...GOOD, barangay: 'Nowhere' })).toBeNull();
  });
});

describe('the delivery address form', () => {
  it('is prefilled from the profile: their name, the account mobile, and their address', () => {
    const user = {
      firstName: 'Maria', middleName: 'Reyes', lastName: 'Santos', mobileNumber: '09181234567',
      street: 'Purok 5', barangay: 'Bagong Silang', city: 'San Jose', province: 'Batangas', postalCode: '4227',
    } as UserAccount;
    expect(addressFromProfile(user)).toEqual({
      recipientName: 'Maria Reyes Santos', recipientMobile: '09181234567', addressLine: 'Purok 5',
      barangay: 'Bagong Silang', city: 'San Jose', province: 'Batangas', postalCode: '4227', landmark: '',
    });
    expect(addressFromProfile(null)).toEqual(blankDeliveryAddress());
  });

  it('reopens on the address a delivery was asked for', () => {
    expect(addressFromDelivery(delivery({ postalCode: null, landmark: null }))).toEqual({
      recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Purok 3, Rizal St.',
      barangay: 'Poblacion', city: 'San Jose', province: 'Batangas', postalCode: '', landmark: '',
    });
  });

  it('sends a pick-up with no address, and a delivery trimmed, blank optional fields as null', () => {
    expect(deliveryChoiceRequest({ receiveBy: 'pickup', address: GOOD })).toEqual({ receiveBy: 'pickup' });
    expect(deliveryChoiceRequest({ receiveBy: 'delivery', address: { ...GOOD, barangay: 'poblacion', city: ' San Jose ' } })).toEqual({
      receiveBy: 'delivery',
      address: {
        recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Purok 3, Rizal St.',
        barangay: 'Poblacion', city: 'San Jose', province: 'Batangas', postalCode: null, landmark: null,
      },
    });
  });

  it('writes the address on one line', () => {
    expect(deliveryAddressLine(delivery())).toBe('Purok 3, Rizal St., Brgy. Poblacion, San Jose, Batangas, 4227');
  });
});

describe('deliveryStatusText — where the delivery stands, for the citizen', () => {
  it('names each state the contract lists', () => {
    expect(deliveryStatusText(delivery()).title).toBe('Delivery requested');
    expect(deliveryStatusText(delivery({ status: 'out-for-delivery' })).title).toBe('On its way');
    expect(deliveryStatusText(delivery({ status: 'delivered' })).detail).toContain('confirm');
    expect(deliveryStatusText(delivery({ status: 'received', receivedAt: '2026-11-05T02:00:00.000Z' })).title).toMatch(/^Received on /);
    expect(deliveryStatusText(delivery({ status: 'closed' })).detail).toContain('proof of delivery');
    expect(deliveryStatusText(delivery({ status: 'returned' })).title).toBe('The courier brought it back to the office');
  });

  it('never breaks on a status it does not know', () => {
    expect(deliveryStatusText(delivery({ status: 'lost-in-transit' })).title).toBe('Delivery by courier');
  });
});

describe('formatDay', () => {
  it('reads YYYY-MM-DD as that calendar day', () => {
    expect(formatDay('2026-11-03')).toContain('3');
    expect(formatDay('2026-11-03')).toContain('2026');
    expect(formatDay(null)).toBe('—');
  });
});
