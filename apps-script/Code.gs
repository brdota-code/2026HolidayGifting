/**
 * 2026 Holiday Gifting: backend (Google Apps Script)
 *
 * This script lives inside the Google Sheet that holds your employee list.
 * It does three things:
 *   1. Checks an employee's personal password and returns their first name,
 *      personal message and the gift options for their country
 *   2. Receives their gift choice, saves it to the "Responses" tab
 *   3. Emails you a summary of every choice
 *
 * Passwords, names and personal messages stay in the Google Sheet only.
 * Nothing private is stored in the public website code.
 *
 * See README.md for step by step setup.
 */

// ---------------------------------------------------------------------------
// SETTINGS: edit these in the Apps Script editor
// ---------------------------------------------------------------------------

const SETTINGS = {
  // Where choice notifications are sent. Leave empty to send them to the
  // Google account that owns this script.
  NOTIFY_EMAIL: '',

  // Tab names in the Google Sheet
  EMPLOYEES_SHEET: 'Employees',
  RESPONSES_SHEET: 'Responses',

  // Set to false if you do not want people to change their choice after submitting
  ALLOW_CHANGES: true,
};

/**
 * Gift options per country. The "Country" column in the Employees tab must
 * match one of these keys (case does not matter). Anyone whose country is not
 * listed gets DEFAULT.
 *
 * Option types:
 *   giftcard : shows a vendor dropdown
 *   charity  : shows charity name / website fields
 */
const COUNTRY_OPTIONS = {
  'FRANCE': [
    {
      id: 'giftcard',
      type: 'giftcard',
      label: 'A gift card',
      description: 'Pick the store you would enjoy most',
      vendors: ['Decathlon', 'Zalando', 'Fnac', 'Sephora', 'Galeries Lafayette', 'Amazon.fr'],
    },
    {
      id: 'charity',
      type: 'charity',
      label: 'Thanks, but I would rather you donate €50 to my preferred charity',
      description: 'Tell us which charity and we will take care of the rest',
    },
  ],

  // Examples for other countries: confirm vendors before sending
  'GERMANY': [
    {
      id: 'giftcard',
      type: 'giftcard',
      label: 'A gift card',
      description: 'Pick the store you would enjoy most',
      vendors: ['Decathlon', 'Zalando', 'MediaMarkt', 'Douglas', 'IKEA', 'Amazon.de'],
    },
    {
      id: 'charity',
      type: 'charity',
      label: 'Thanks, but I would rather you donate €50 to my preferred charity',
      description: 'Tell us which charity and we will take care of the rest',
    },
  ],

  'US': [
    {
      id: 'giftcard',
      type: 'giftcard',
      label: 'A gift card',
      description: 'Pick the store you would enjoy most',
      vendors: ['Amazon', 'Target', 'Nike', 'REI', 'Starbucks', 'DoorDash'],
    },
    {
      id: 'charity',
      type: 'charity',
      label: 'Thanks, but I would rather you donate $50 to my preferred charity',
      description: 'Tell us which charity and we will take care of the rest',
    },
  ],

  'DEFAULT': [
    {
      id: 'giftcard',
      type: 'giftcard',
      label: 'A gift card',
      description: 'Pick the store you would enjoy most',
      vendors: ['Amazon', 'Decathlon', 'Zalando', 'IKEA'],
    },
    {
      id: 'charity',
      type: 'charity',
      label: 'Thanks, but I would rather you donate the equivalent of €50 to my preferred charity',
      description: 'Tell us which charity and we will take care of the rest',
    },
  ],
};

// ---------------------------------------------------------------------------
// Web endpoints
// ---------------------------------------------------------------------------

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Invalid request' });
  }

  try {
    if (body.action === 'login') return json_(handleLogin_(body));
    if (body.action === 'submit') return json_(handleSubmit_(body));
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Something went wrong on our side. Please try again in a minute.' });
  }
}

function doGet() {
  return json_({ ok: true, message: 'Holiday gifting backend is running' });
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function handleLogin_(body) {
  const throttle = checkThrottle_();
  if (throttle) return throttle;

  const employee = findEmployee_(body.password);
  if (!employee) {
    registerFailedAttempt_();
    return { ok: false, error: 'That code does not look right. Please check your email and try again.' };
  }

  const previous = findResponse_(employee.password);
  return {
    ok: true,
    employee: {
      firstName: employee.firstName,
      email: employee.email,
      country: employee.country,
      message: employee.message,
    },
    options: optionsFor_(employee.country),
    previousChoice: previous,
    allowChanges: SETTINGS.ALLOW_CHANGES,
  };
}

function handleSubmit_(body) {
  const throttle = checkThrottle_();
  if (throttle) return throttle;

  const employee = findEmployee_(body.password);
  if (!employee) {
    registerFailedAttempt_();
    return { ok: false, error: 'Your session has expired. Please log in again.' };
  }

  const previous = findResponse_(employee.password);
  if (previous && !SETTINGS.ALLOW_CHANGES) {
    return { ok: false, error: 'Your choice has already been recorded.' };
  }

  const choice = validateChoice_(body.choice || {}, optionsFor_(employee.country));
  if (choice.error) return { ok: false, error: choice.error };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    saveResponse_(employee, choice, !!previous);
  } finally {
    lock.releaseLock();
  }

  sendNotification_(employee, choice, !!previous);
  return { ok: true, choice: choice };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateChoice_(raw, options) {
  const option = options.filter(function (o) { return o.id === raw.optionId; })[0];
  if (!option) return { error: 'Please choose one of the options.' };

  const result = {
    optionId: option.id,
    optionLabel: option.label,
    vendor: '',
    charityName: '',
    charityWebsite: '',
    deliveryEmail: clean_(raw.deliveryEmail, 200),
    note: clean_(raw.note, 1000),
  };

  if (option.type === 'giftcard') {
    if (option.vendors.indexOf(raw.vendor) === -1) return { error: 'Please choose a store for your gift card.' };
    result.vendor = raw.vendor;
  }

  if (option.type === 'charity') {
    result.charityName = clean_(raw.charityName, 200);
    result.charityWebsite = clean_(raw.charityWebsite, 300);
    if (!result.charityName) return { error: 'Please tell us which charity you would like us to support.' };
  }

  return result;
}

function clean_(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

// ---------------------------------------------------------------------------
// Sheet access
// ---------------------------------------------------------------------------

/**
 * Employees tab columns (row 1 is the header, order matters):
 *   A Password | B First Name | C Last Name | D Email | E Country | F Personal Message
 */
function findEmployee_(password) {
  const code = String(password || '').trim();
  if (!code) return null;

  const rows = getSheet_(SETTINGS.EMPLOYEES_SHEET).getDataRange().getValues().slice(1);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[0]).trim() !== '' && String(r[0]).trim() === code) {
      return {
        password: String(r[0]).trim(),
        firstName: String(r[1]).trim(),
        lastName: String(r[2]).trim(),
        email: String(r[3]).trim(),
        country: String(r[4]).trim(),
        message: String(r[5]).trim(),
      };
    }
  }
  return null;
}

const RESPONSE_HEADERS = [
  'Submitted At', 'Password', 'First Name', 'Last Name', 'Employee Email', 'Country',
  'Choice', 'Vendor', 'Charity Name', 'Charity Website', 'Delivery Email', 'Note', 'Changed?',
];

function findResponse_(password) {
  const sheet = getResponsesSheet_();
  const rows = sheet.getDataRange().getValues().slice(1);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][1]).trim() === password) {
      return {
        submittedAt: rows[i][0] instanceof Date ? rows[i][0].toISOString() : String(rows[i][0]),
        optionLabel: rows[i][6],
        vendor: rows[i][7],
        charityName: rows[i][8],
      };
    }
  }
  return null;
}

function saveResponse_(employee, choice, isChange) {
  getResponsesSheet_().appendRow([
    new Date(), employee.password, employee.firstName, employee.lastName, employee.email,
    employee.country, choice.optionLabel, choice.vendor, choice.charityName,
    choice.charityWebsite, choice.deliveryEmail, choice.note, isChange ? 'Yes' : '',
  ].map(safeCell_));
}

// Stops typed text from being treated as a spreadsheet formula
function safeCell_(value) {
  if (typeof value === 'string' && /^[=+\-@]/.test(value)) return "'" + value;
  return value;
}

function getResponsesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SETTINGS.RESPONSES_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(SETTINGS.RESPONSES_SHEET);
    sheet.appendRow(RESPONSE_HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, RESPONSE_HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Missing tab: ' + name);
  return sheet;
}

function optionsFor_(country) {
  let key = String(country || '').trim().toUpperCase();
  if (['USA', 'UNITED STATES', 'UNITED STATES OF AMERICA'].indexOf(key) !== -1) key = 'US';
  return COUNTRY_OPTIONS[key] || COUNTRY_OPTIONS.DEFAULT;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function sendNotification_(employee, choice, isChange) {
  const to = SETTINGS.NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
  const name = (employee.firstName + ' ' + employee.lastName).trim();
  const subject = (isChange ? 'Updated gift choice: ' : 'Gift choice: ') + name + ' (' + employee.country + ')';

  const lines = [
    ['Employee', name],
    ['Employee email', employee.email],
    ['Country', employee.country],
    ['Choice', choice.optionLabel],
  ];
  if (choice.vendor) lines.push(['Gift card store', choice.vendor]);
  if (choice.charityName) lines.push(['Charity', choice.charityName]);
  if (choice.charityWebsite) lines.push(['Charity website', choice.charityWebsite]);
  if (choice.deliveryEmail) lines.push(['Send gift card to', choice.deliveryEmail]);
  if (choice.note) lines.push(['Note', choice.note]);
  if (isChange) lines.push(['Status', 'This replaces an earlier choice']);

  const text = lines.map(function (l) { return l[0] + ': ' + l[1]; }).join('\n');
  const html = '<table style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">' +
    lines.map(function (l) {
      return '<tr><td style="padding:4px 16px 4px 0;color:#666">' + escapeHtml_(l[0]) +
        '</td><td style="padding:4px 0"><b>' + escapeHtml_(l[1]) + '</b></td></tr>';
    }).join('') + '</table>';

  const options = { htmlBody: html, name: 'Holiday Gifting' };
  if (employee.email && employee.email.indexOf('@') > 0) options.replyTo = employee.email;
  MailApp.sendEmail(to, subject, text, options);
}

function escapeHtml_(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ---------------------------------------------------------------------------
// Simple protection against password guessing
// (blocks logins for 10 minutes after 30 wrong codes in 10 minutes)
// ---------------------------------------------------------------------------

function checkThrottle_() {
  const fails = Number(CacheService.getScriptCache().get('failed_logins') || 0);
  if (fails >= 30) return { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' };
  return null;
}

function registerFailedAttempt_() {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('failed_logins') || 0) + 1;
  cache.put('failed_logins', String(fails), 600);
}

// ---------------------------------------------------------------------------
// Helpers you can run by hand from the Apps Script editor
// ---------------------------------------------------------------------------

/**
 * Fills in a random, easy to type password (e.g. "PINE-4821-SNOW") for every
 * employee row that does not have one yet. Select this function in the
 * editor toolbar and click Run.
 */
function generateMissingPasswords() {
  const words = ['PINE', 'SNOW', 'STAR', 'GLOW', 'FROST', 'MAPLE', 'CEDAR', 'BELL', 'COCOA', 'EMBER',
    'HOLLY', 'MERRY', 'CANDLE', 'WINTER', 'COZY', 'SPARK', 'NORTH', 'CLOVE', 'GIFT', 'CHEER'];
  const sheet = getSheet_(SETTINGS.EMPLOYEES_SHEET);
  const values = sheet.getDataRange().getValues();
  const used = {};
  values.slice(1).forEach(function (r) { if (r[0]) used[String(r[0]).trim()] = true; });

  let created = 0;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() || !String(values[i][1]).trim()) continue;
    let code;
    do {
      const w1 = words[Math.floor(Math.random() * words.length)];
      const w2 = words[Math.floor(Math.random() * words.length)];
      code = w1 + '-' + (1000 + Math.floor(Math.random() * 9000)) + '-' + w2;
    } while (used[code]);
    used[code] = true;
    sheet.getRange(i + 1, 1).setValue(code);
    created++;
  }
  SpreadsheetApp.getActiveSpreadsheet().toast(created + ' password(s) created');
}

/**
 * Creates the Employees tab with the right headers and one sample row.
 * Run once on a new Google Sheet.
 */
function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SETTINGS.EMPLOYEES_SHEET);
  if (!sheet) sheet = ss.insertSheet(SETTINGS.EMPLOYEES_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Password', 'First Name', 'Last Name', 'Email', 'Country', 'Personal Message']);
    sheet.appendRow(['', 'Camille', 'Martin', 'camille.martin@example.com', 'France',
      'The way you led the pricing diagnostic in the spring set the tone for the whole engagement.']);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
  }
  getResponsesSheet_();
}

/** Sends a test email so you can confirm notifications reach your inbox. */
function sendTestEmail() {
  sendNotification_(
    { firstName: 'Test', lastName: 'Employee', email: '', country: 'France', password: 'TEST' },
    { optionLabel: 'A gift card', vendor: 'Decathlon', charityName: '', charityWebsite: '', deliveryEmail: 'test@example.com', note: '' },
    false
  );
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
