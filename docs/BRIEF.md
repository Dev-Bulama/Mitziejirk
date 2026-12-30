# BUILD: Mitzie's Jerk Kitchen pre-order website

You are building a production pre-order food website for **Mitzie's Jerk Kitchen**, a Jamaican kitchen in Etobicoke, Toronto. It replaces the current WordPress site at https://mitziesjerkkitchen.ca/.

Customers order **one or two days ahead**, pick a date and time window, then choose pickup or delivery. Every screen must serve that idea.

**Stack:** Node.js 20+, Express, MySQL 8 / MariaDB 10.6+, EJS, Tailwind CSS (compiled), vanilla JavaScript. It must deploy to Hostinger hPanel and to cPanel.

**Order of work:** front end first, with screenshots of every page for my approval. No MySQL work until I approve the front end.

---

## 1. How to work with me

1. Work through the phases in section 11, in order. At the end of each phase, STOP and wait for me to type `APPROVED` or send changes.
2. After building any page, run it, take screenshots, **open the screenshots and look at them yourself**, fix what is wrong, then show me.
3. Take each page at three widths: 390px, 768px and 1440px, full page. Save them as `screenshots/{phase}/{page}-{width}.png`.
4. Also capture the states that matter: empty cart, item sheet open, sold out, date closed, form errors, order confirmed.
5. Build `screenshots/index.html`, a contact sheet of every screenshot grouped by page. Give me its path and list each file at every stop.
6. Use Playwright for screenshots, as a dev dependency only. It must never be needed on the server.
7. If a fact about the business is missing, do not invent it. Use a clearly marked setting and add it to `OWNER-QUESTIONS.md`.
8. Keep a `CLAUDE.md` with architecture, commands, decisions and the current phase, so a new session can continue.
9. Commit after each approved phase. Never commit `.env`.

**Files I will put in the project:** the logo at `assets-source/logo.jpg` (1340 x 480, white background). If it is missing, ask me for it before you design anything.

---

## 2. The business

| Fact | Value |
|---|---|
| Name | Mitzie's Jerk Kitchen |
| Address | 20 Lockport Ave, Etobicoke, ON M8Z 2R7 |
| Phone | +1 289-681-6086 |
| Email | info@mitziesjerkkitchen.ca |
| Hours | Mon-Fri 12pm-7pm. Sat 1pm-5pm, **pickup only**. Sunday not listed, so treat as closed |
| Ordering rule | At least 24 hours ahead. Catering and large groups 48-72 hours |
| Instagram | https://www.instagram.com/jerkmitzies |
| TikTok | https://www.tiktok.com/@mitzies.jerk.kitc |
| Facebook | https://www.facebook.com/share/1CGqY5FVaY/ |
| Timezone / currency | America/Toronto, CAD |

**What research shows about Mitzie:**

- Local press covered "Mitzie's Jerk" at 3337 Bloor St W: a small spot where Mitzie greeted people herself, asked how the food was, and tried to accommodate requests.
- Reviewers praised the jerk chicken, jerk pork, curry goat, fall-off-the-bone oxtail and rotis, and the rice and coleslaw.
- A past favourite was the "Mix-Up": small portions of several meats in one box with rice and coleslaw.
- She offered catering and Saturday delivery in that era.
- She now appears to work as a takeout and pre-order kitchen, not a dining room.

Treat the link between the Bloor St restaurant and today's kitchen, and all history, as **unconfirmed** until the owner approves the wording. Put it in `OWNER-QUESTIONS.md`.

**What she needs from this site:**

1. To know tomorrow's exact cooking quantities before she shops and preps.
2. To cap how many portions she sells per dish per day, especially oxtail and goat.
3. To close a day in one tap when she is off or fully booked.
4. Payment up front, so she never cooks for a no-show.
5. To run everything from her phone, in large plain buttons.
6. To take catering requests without endless phone calls.
7. To take direct orders and keep the customer relationship.

---

## 3. Problems on the current site that must not carry over

- Prices display as **NGN**. They must be **CAD**, for example `$20.99`.
- Home page badges claim "65%", "90%" and "100% off". They do not match the menu. Remove them all.
- Most menu items say "Sale!" with a struck-through price equal to the real price. Only show a sale when the old price is genuinely higher.
- The "email" link points to a different Gmail address. Use `info@mitziesjerkkitchen.ca` only.
- The map link opens New York. It must open 20 Lockport Ave, Etobicoke.
- Template leftovers: a New York address, a "+012" phone, "2,500 guests", "10,000 m²", and links to `demo.casethemes.net`.
- "Book a Table" and "Make Reservation" buttons with no reservation system behind them. Drop them.
- Food photos have empty alt text.

---

## 4. Menu and inventory to seed

Prices are taken from the live site. Convert the label to CAD and keep the numbers. All were marked "In Stock".

Image base: `https://mitziesjerkkitchen.ca/wp-content/uploads/`

| Item | Price | Large adds | Category | Image file |
|---|---|---|---|---|
| Jerk Chicken (featured) | 14.99 | +3.00 | Jerk | `2026/02/WhatsApp-Image-2026-02-05-at-10.25.37-PM.jpeg` |
| Jerk Pork | 14.99 | check | Jerk | `2026/02/WhatsApp-Image-2026-02-05-at-10.28.46-PM-1.jpeg` |
| Oxtail | 20.99 | +4.50 | Stews & Curries | `2026/02/WhatsApp-Image-2026-02-05-at-10.29.37-PM-1.jpeg` |
| Curry Goat | 18.99 | check | Stews & Curries | `2026/02/WhatsApp-Image-2026-02-05-at-10.29.37-PM-2.jpeg` |
| Curry Chicken | 14.99 (was 16.99) | check | Stews & Curries | `2026/02/WhatsApp-Image-2026-02-05-at-10.30.33-PM-1.jpeg` |
| Fried Chicken | 14.99 | check | Fried & BBQ | `2026/02/WhatsApp-Image-2026-02-05-at-10.28.46-PM.jpeg` |
| BBQ Chicken | 14.99 | check | Fried & BBQ | `2026/02/WhatsApp-Image-2026-02-05-at-10.30.33-PM.jpeg` |
| Jerk Chicken Roti | 15.00 | check | Roti | `2026/02/WhatsApp-Image-2026-02-05-at-10.34.29-PM.jpeg` |
| Curry Chicken Roti | 15.00 | check | Roti | `2026/02/WhatsApp-Image-2026-02-05-at-10.34.29-PM-1.jpeg` |
| Chicken Soup | 8.50 | +1.99 | Soup | `2026/03/IMG_3770-273x300.jpeg` (try `2026/03/IMG_3770.jpeg` for full size) |

Extra gallery photo: `2026/02/WhatsApp-Image-2026-02-05-at-10.34.29-PM-2.jpeg`

**"check" means:** open the product page and read the Large add-on price. The pages are:
`/food/jerk-pork/`, `/food/curry-goat/`, `/food/curry-chicken/`, `/food/fried-chicken/`, `/food/bbq-fried-chicken/`, `/food/jerk-chicken-roti/`, `/food/jerk-curry-roti/`

If a page has no Large option, or you cannot read it, sell one size and add it to `OWNER-QUESTIONS.md`. Never guess a price.

**Fetching rules:** the site limits rapid requests. Fetch one URL at a time, 10 seconds apart, and save everything locally on the first pass. If you are refused, stop and ask me to download the uploads folder from the hosting file manager. Do not work around the limit.

**Images:** open every photo and confirm it matches its dish before you assign it. Save originals in `assets-source/`. Generate WebP and JPEG at 400, 800 and 1200px without upscaling. Write real alt text. Serve them from our own server, never from the old site.

**Mentioned on the old site without a price.** Seed as hidden drafts, not visible to customers: Jerk Fish, Wings & Platters, Rice & Peas, Festival, Fried Plantain, Coffee, Juice, Breakfast.

**Mix-Up Box.** Build the option-group support for it (choose several meats in one box), and seed it hidden with no price until the owner confirms.

---

## 5. Ordering rules

This is the heart of the product. Put it in one tested module, `services/scheduling.js`, used by both the storefront and the server.

1. **Lead time:** a slot can be booked only if its start is at least 24 hours away. Catering minimum is 48 hours, with 72 recommended.
2. **Date first:** the customer chooses a date before or while browsing. The menu then shows what is available that day.
3. **Default date:** the earliest open date. Show dates up to 14 days ahead.
4. **Windows:** 60-minute windows within opening hours. Default maximum is 8 orders per window, editable.
5. **Methods by day:** Mon-Fri pickup or delivery. Saturday pickup only. Sunday closed. All editable.
6. **Portion limits:** each dish has a daily limit per date. Default 20, marked as a placeholder. A Large counts as one portion unless the admin changes it.
7. **Availability states:** Available, Only X left (5 or fewer), Sold out for this date, Not cooked this day. When sold out, offer the next available date in one tap.
8. **Changing the date** with items in the cart rechecks everything. Clearly list what is unavailable, and never remove items silently.
9. **Holding portions:** starting payment holds the portions and window for 15 minutes. Expired holds return to stock.
10. **No overselling:** use a MySQL transaction with `SELECT ... FOR UPDATE`. Recheck price, stock, window and lead time on the server at checkout.
11. **Cancellation:** free until 24 hours before the slot, editable. After that, the customer must contact the kitchen.
12. **Time handling:** all rules run in America/Toronto, including daylight saving changes. Store times in UTC.

**Pickup:** free. Show the address, a map link and the chosen window.

**Delivery:** zones by postal code prefix, each with a fee, minimum order and on/off switch. The customer enters a postal code early and gets an instant answer. Seed these as **placeholders for the owner to confirm**:

| Zone | Prefixes | Fee | Minimum |
|---|---|---|---|
| Nearby | M8V M8W M8X M8Y M8Z | $5.00 | $30 |
| Wider Etobicoke | M9A M9B M9C M9P M9R M9V M9W | $8.00 | $40 |
| Outside | everything else | Offer pickup or a catering quote | - |

Delivery options: hand it to me, leave at door, meet in lobby. Collect unit, buzzer and driver notes.

**Tax:** 13% HST through one editable setting. Show subtotal, delivery, discount, HST, tip and total separately. Ask the owner whether listed prices already include tax, and have her accountant confirm the rules.

**Payment:**
- Stripe: cards, Apple Pay and Google Pay. Card data never touches our server.
- Interac e-Transfer: the order stays "Awaiting payment" with a unique reference. The admin confirms it. It expires after a set time and releases its portions.
- Pay at pickup: built, but off by default.

---

## 6. Design direction

Use https://www.callchefathome.com/ as the **quality bar only**. Study its clear ordering, dish-led hero, quick add-ons, category navigation, catering form and accessibility.

**Do not copy it.** That business lists the same street address as Mitzie's, so customers may see both. Do not reuse its text, photos, reviews, layout, side border pattern, circular plate hero, orbiting add-ons, cooking-pot loader or orange/blue palette. A visitor must never confuse the two.

### Where we beat it

| Reference | Mitzie's |
|---|---|
| Built around "ready in 15 min" | Built around "choose your day" |
| Loading screen with a percentage | No loader. Content shows at once |
| Food appears after a dark hero | Food, date and price visible on the first mobile screen |
| Pickup/delivery toggle | Date, window, method and postal code in one short step |
| No visible stock | Live portions left for the chosen date |

### Signature element: the Day Strip

A horizontal strip of upcoming days. Each shows weekday, date and status: Open, Filling up, Full, Pickup only, Closed. Picking a day updates the whole menu. It sits in the hero, then becomes a slim sticky bar: "Friday 9 Jan, 1-2pm, Pickup. Change". This is what people should remember about the site. Keep everything around it quiet.

### Colour, sampled from the logo and the flag in it

| Token | Hex | Use |
|---|---|---|
| `--jerk-red` | `#ED1A23` | Large display text, shapes, accents |
| `--jerk-red-deep` | `#CF111A` | Buttons and red text (5.6:1 on white) |
| `--char` | `#1F1F1F` | Text, dark sections |
| `--paper` | `#FFFFFF` | Main background, matches the logo |
| `--ash` | `#F4F4F2` | Secondary background |
| `--flag-green` | `#00A34D` | Status dots and shapes only |
| `--flag-green-deep` | `#007A3A` | "Available" text |
| `--flag-gold` | `#E6E51A` | Small highlights on dark only |
| `--smoke` | `#5C5C5C` | Secondary text |

`#ED1A23` on white is only 4.4:1, so never use it for small text or behind small white text. Red leads. Green and gold stay small. Do not turn the site into a flag.

### Logo
Do not redraw, recolour or distort it. Its grey shadow needs a white background, so use a white header. In dark sections, place it on a white panel. Make a clean trimmed PNG and WebP. Build the favicon from the red "J" of the logo and show it to me.

### Type
Archivo variable, self-hosted. Headlines: weight 800, expanded width, tight line height. Body: weight 400, normal width, at least 16px. Prices use tabular figures. The chalk texture of "kitchen" in the logo may inspire one divider detail, no more.

### Photography
The food photos are portrait phone pictures. Use tall 4:5 crops and let the food fill the frame. Apply light, consistent exposure correction only. Never generate fake food images or use stock photos as her dishes.

### Motion
Short and useful: day selection, add to cart, sheet opening. Under 250ms. Respect `prefers-reduced-motion`.

### Avoid
Identical card grids everywhere, glass effects, purple gradients, emoji as icons, auto-playing carousels, palm trees, beach scenes, Rasta stereotypes, fake patois, and invented statistics.

### Words
Plain, warm, short. Sentence case. Buttons say what happens: "Add to Friday's order", "Pay $47.92". Errors say how to fix the problem.

---

## 7. Customer pages

1. **Home** `/` - Headline about ordering ahead, Day Strip, a featured dish with its price, how it works in 3 steps, popular dishes for the chosen day, catering, Mitzie's story, delivery check by postal code, FAQ, footer.
2. **Menu** `/menu` - Sticky day bar, category navigation, search, spice filter, live availability, sold-out handling, sticky cart on mobile.
3. **Dish** `/menu/:slug` - A bottom sheet on mobile and a panel on desktop, plus a real page for sharing and SEO. Size, spice (mild or spicy, for jerk dishes), options, notes, quantity, live total.
4. **Cart** - A drawer and a `/cart` page. Edit items, one relevant suggestion, clear totals.
5. **Checkout** `/checkout` - One page in four short parts: When, How, Your details, Payment. Guest checkout by default. Order summary always reachable.
6. **Confirmation** `/order/:token` - Number, date, window, address, items, next steps, add to calendar, print.
7. **Track order** `/track` - Order number plus phone or email. Steps: Received, Confirmed, Cooking, Ready or Out for delivery, Completed.
8. **Catering** `/catering` - Event type, date (48-hour minimum), guests, dishes, budget, pickup or delivery, notes. The owner replies with a quote and deposit link.
9. **Our story** `/our-story`
10. **Gallery** `/gallery`
11. **Delivery and pickup** `/delivery` - Postal code checker, zones, hours, map.
12. **FAQ** `/faq`
13. **Contact** `/contact`
14. **Account** `/account` - Optional. Email sign-in link, past orders, reorder for a new date, saved addresses.
15. **Legal** - Privacy, Terms, Refunds and cancellations, Allergens, Accessibility, Cookies. Mark all as drafts for review.
16. **404, 500 and "Kitchen is closed"** pages.

**Reviews:** build the section but hide it until there are real, approved reviews. Never write or borrow any.

**Allergens:** never state allergens the owner has not confirmed. Show "Ask us about allergens" with a phone link until she has.

---

## 8. Admin, designed for Mitzie's phone

Large touch targets, plain English, one main task per screen.

1. **Today** - What to hand out now, ordered by window. One tap changes status. Call or text the customer.
2. **Tomorrow's cook sheet** - Total portions per dish and size, spice split and notes. Prints on one page. This is the most important admin screen.
3. **Orders** - Filter by date, status and method. Refund, reschedule, cancel, print ticket. Add a phone order by hand, using the same stock rules.
4. **Calendar** - Close a day in one tap, change hours, set holidays, limit windows. Warn if orders already exist.
5. **Menu** - Add and edit dishes, sizes, options, prices, photos, days cooked, hide or show.
6. **Stock** - Portion limits per dish per date, copy last week, "sold out now" button.
7. **Shopping list** - Optional ingredients per dish, multiplied by booked portions for chosen dates. Low-stock alert for ingredients she tracks.
8. **Catering** - Request, quote, deposit, confirmed, done.
9. **Delivery** - Zones, fees, minimums, and a daily route list by window.
10. **Customers** and **discount codes**
11. **Reports** - Sales by day and dish, HST collected, pickup against delivery, CSV export.
12. **Settings** - Hours, lead time, tax, payment methods, messages, staff.

Roles: Owner, Kitchen (orders and cook sheet only), Driver (their deliveries only).

New orders appear by polling every 20 seconds with an optional sound. Do not use WebSockets.

**Notifications:** email for order received, payment confirmed, reminder the day before, ready or on the way, cancelled, refunded. The owner gets an instant new-order email and a daily cook sheet at a set time. Put SMS behind an adapter, off by default.

---

## 9. Technical rules

**Hosting compatibility**
- `app.js` at the root is the startup file and listens on `process.env.PORT`.
- CommonJS modules, for cPanel's Passenger.
- No Docker, Redis, background workers, WebSockets or headless browser in production.
- Avoid packages that compile on install. Use `bcryptjs`, not `bcrypt`. Process seed images before deployment. For admin uploads, use `sharp` and fall back to storing a validated original if it cannot load.
- Commit the compiled CSS so the server needs no build step.
- Scheduled jobs are plain scripts, `node scripts/cron/*.js`, for hosting cron. Also expose them through a secret-protected URL. Both must be safe to run twice.
- Trust the proxy correctly. Keep uploads outside the deployed code so a redeploy never deletes them.

**Structure:** `app.js`, `config/`, `routes/`, `controllers/`, `services/`, `repositories/`, `middleware/`, `views/`, `public/`, `database/migrations/`, `database/seeds/`, `scripts/`, `tests/`.

In the front-end phases, repositories read from JSON files. In phase 4 they switch to MySQL **without changing any view or route**.

**Database:** `mysql2` pool with a small connection limit, prepared statements, InnoDB, utf8mb4, foreign keys, numbered migrations. Store money as integer cents. Copy item names and prices onto each order so later menu edits never change old orders.

Main tables: users, sessions, customers, addresses, categories, products, product_sizes, option_groups, options, product_option_groups, business_hours, date_overrides, time_windows, daily_stock, stock_holds, ingredients, recipe_items, delivery_zones, orders, order_items, order_item_options, order_status_history, payments, refunds, webhook_events, discount_codes, catering_requests, notifications_log, settings, audit_log.

**Security:** Helmet with a real content policy, CSRF protection, rate limits on login, checkout and tracking, server-side validation, output escaping, secure cookies, MySQL sessions, checked file types on upload, unguessable order tokens, audit log for admin actions. Verify Stripe webhook signatures on the raw body and process each event once. Create the first admin from a command, never a default password.

**Canada:** newsletter consent separate and unticked by default, with unsubscribe. Collect only the personal data an order needs. Non-essential cookies stay off until accepted.

**Accessibility:** WCAG 2.2 AA. Full keyboard use, visible focus, labelled fields, announced cart updates, 44px touch targets. Never use colour alone for status.

**Performance on a mid-range phone:** LCP under 2.5s, CLS under 0.1, under 100KB of our own JavaScript. Lighthouse 90+ for performance and 95+ for accessibility and SEO.

**SEO:** server-rendered pages, unique titles, Restaurant and Menu structured data using confirmed facts only, sitemap, robots, share images. Redirect old URLs with 301s: `/food/:slug/`, `/gallery-grid-view/`, `/contact-us/`.

---

## 10. Tests that must pass

- Ordering at 23h59m ahead is refused. At 24h it is accepted.
- Saturday delivery and any Sunday order are refused.
- Two customers buying the last oxtail at once: exactly one succeeds.
- An expired hold returns its portions.
- A changed price in the browser is ignored. The server's price is used.
- The same Stripe webhook sent twice creates one paid order.
- Tax, tip, discount and delivery totals are correct to the cent.
- Dates stay correct across both daylight saving changes.
- The full order works by keyboard alone, and at 390px wide.

---

## 11. Phases

**Phase 0 - Plan.** Study both sites. Create `CLAUDE.md` and `OWNER-QUESTIONS.md`. Collect images and missing Large prices. Show me the image-to-dish mapping, sitemap and any conflicts. STOP.

**Phase 1 - Look and feel.** Build the tokens, type, buttons, Day Strip, dish card and header, plus the **Home page only**. Critique your own screenshots: could this belong to any other restaurant? If yes, revise it. Show me. STOP.

**Phase 2 - Customer pages.** Build all pages in section 7 with JSON data and working interactions. Show screenshots in this order, stopping after each group:
- 2a: Menu, Dish, Cart. STOP.
- 2b: Checkout, Confirmation, Track order. STOP.
- 2c: Catering, Our story, Gallery, Delivery, FAQ, Contact, Account, Legal, error pages. STOP.

**Phase 3 - Admin screens.** All of section 8 with JSON data. Screenshots at phone width first. STOP.

**Phase 4 - Backend.** MySQL, migrations, seeds, scheduling, stock, sign-in, admin actions. Tests pass. STOP.

**Phase 5 - Payments and messages.** Stripe in test mode, e-Transfer, refunds, emails, cron. Show a complete test order and its emails. STOP.

**Phase 6 - Quality.** Full tests, accessibility, performance, security review, final screenshots of every page. Report honestly what passes and what does not. STOP.

**Phase 7 - Deployment.** Write `DEPLOY-HPANEL.md` and `DEPLOY-CPANEL.md` with exact steps: database, environment variables, migrations, startup file, cron, SSL, webhook, backup and rollback. Also write a one-page `OWNER-GUIDE.md` for Mitzie. Go live on a staging subdomain first. Do not replace the live site without my approval.

---

## 12. Owner questions to start with

1. Current Large prices, and any dishes missing from the menu?
2. What comes with each dinner? Which sides are sold alone, and at what price?
3. Do prices include HST? Is she HST registered?
4. Is Curry Chicken really on sale from $16.99?
5. How many portions of each dish can she cook per day?
6. Who delivers, how far, at what fee? Is delivery really weekdays only?
7. Is she closed on Sunday?
8. Payment methods, e-Transfer email, and tips?
9. Bring back the Mix-Up box or the big sandwiches?
10. Her story in her own words, a photo of her, and permission to mention Bloor Street?
11. Confirmed allergens for each dish?
12. Is she on Uber Eats or DoorDash?

---

**Begin with Phase 0 now. Do not write application code until I approve it.**
