# 2026 Holiday Gifting

A small private site where each employee logs in with their own code, reads a personal thank you note and picks their holiday gift. Every choice is saved to a Google Sheet and emailed to you.

## How it works

- **Website** (`index.html`, `style.css`, `app.js`, `config.js`): hosted for free on GitHub Pages
- **Google Sheet + Apps Script** (`apps-script/Code.gs`): stores employees, passwords and personal messages, checks logins, saves choices and sends the email

Passwords, names and personal messages live only in your Google Sheet. None of that is in this repository, which matters because the repository is public.

## Setup (about 15 minutes)

### 1. Create the Google Sheet

If the sheet was already created for you (tabs Employees, Responses and How to use), skip the `setupSheet` step below and go straight to pasting the code.

1. Create a new Google Sheet (use the Google account where you want the emails to arrive)
2. Open **Extensions > Apps Script**
3. Delete the sample code and paste in the full contents of `apps-script/Code.gs`
4. Click **Save**, choose `setupSheet` in the function dropdown at the top and click **Run** (approve the permission prompts)
5. Back in the Sheet you now have an **Employees** tab. Fill in one row per person:

| Password | First Name | Last Name | Email | Country | Personal Message |
|---|---|---|---|---|---|
| *(leave blank)* | Camille | Martin | camille.martin@company.com | France | The way you led the pricing diagnostic in the spring set the tone for the whole engagement. |

6. In Apps Script, run `generateMissingPasswords` to create a unique code for everyone (for example `PINE-4821-SNOW`). You can also type your own
7. Optional: run `sendTestEmail` to confirm notifications reach your inbox

Notes on the columns:

- **Personal Message** is inserted into the letter right after "...delivering great work." Write it as one or two full sentences. If it is blank, the letter reads naturally without it
- **Country** decides which gift options the person sees (see step 4)
- **Email** pre-fills the gift card delivery address. The employee can change it

### 2. Publish the Apps Script

1. In Apps Script click **Deploy > New deployment**, then the gear icon and **Web app**
2. Set **Execute as: Me** and **Who has access: Anyone**
3. Click **Deploy** and copy the **Web app URL** (ends in `/exec`)

"Anyone" is required so employees do not need a Google login. The script only answers when a valid personal code is sent.

### 3. Connect the website

1. Open `config.js` and paste the URL into `API_URL`
2. Check that `SIGNATURE` shows the name you want at the bottom of the letter
3. Commit the change to the `main` branch
4. In GitHub go to **Settings > Pages**, set Source to **Deploy from a branch**, branch `main`, folder `/ (root)` and save
5. After a minute your site is live at `https://brdota-code.github.io/2026HolidayGifting/`

Before the Apps Script URL is set, the site runs in preview mode: use the code `DEMO` to see the full experience with sample data.

### 4. Gift options per country

Edit `COUNTRY_OPTIONS` at the top of `Code.gs` (in the Apps Script editor, then **Deploy > Manage deployments > Edit > New version** for changes to go live).

- **France**: gift card (Decathlon, Zalando, Fnac, Sephora, Galeries Lafayette, Amazon.fr) or a €50 donation to a charity of their choice
- **Germany**: example set, please confirm the stores
- **US** (also matches "USA" and "United States"): gift card (Amazon, Target, Nike, REI, Starbucks, DoorDash) or a $50 donation, please confirm the stores
- **DEFAULT**: used for any country not listed

To add a country, copy the France block, rename the key (for example `'SPAIN'`) and adjust the stores. The key must match the Country column (upper or lower case is fine).

### 5. Send it out

Email each person the site link plus their personal code. Choices appear in the **Responses** tab and in your inbox. If someone changes their mind, they can log in again and update their choice (the email is flagged "Updated gift choice"). To turn that off, set `ALLOW_CHANGES: false` in `Code.gs`.

## Where emails go

By default, notifications go to the Google account that owns the Apps Script. To send them somewhere else, set `NOTIFY_EMAIL` in the Apps Script editor. Avoid committing a personal address to this public repository.
