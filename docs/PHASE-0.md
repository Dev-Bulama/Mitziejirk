# Phase 0: findings and plan

Status: approved.

## Research (search results only, not confirmed by the owner)

- Several listings and a 2017 blog post describe "Mitzie's Jerk" at 3337 Bloor St W: small, friendly takeout, owner often on site, jerk chicken and pork praised, a Mix-Up of several meats, catering, Saturday delivery. This matches the brief. The link to today's kitchen is still unconfirmed.
- [Streets of Toronto](https://streetsoftoronto.com/streats/mitzies-jerk-kitchen/) lists 20 Lockport Ave as **Permanently Closed**, with the same phone number as the brief.
- [MainMenus](https://mainmenus.com/etobicoke-on-restaurants/jamaican-cuisine/mitzies-jerk-kitchen) gives 10 Lockport Ave and calls it a cloud kitchen.
- callchefathome.com (Chef@Home, Nigerian food) publishes the same address, 20 Lockport Ave, M8Z 2R7, in its page data. The overlap is real.
- [Hostinger](https://docs.hostinger.com/node.js/overview) says its web and cloud plans run Node.js apps; older articles limit it to Business and Cloud. Check the actual plan.

## Image-to-dish mapping

I opened every photo. All ten match their dish. Picture sheet: `docs/image-mapping.jpg`. Originals: `assets-source/old-site/`.

| Dish | File (short name) | Size | What the photo shows |
|---|---|---|---|
| Jerk Chicken | 10.25.37-PM | 1328x1599 | Dark, glazed chicken pieces with rice and beans |
| Jerk Pork | 10.28.46-PM-1 | 1286x1600 | Chopped, charred pork with rice and beans |
| Oxtail | 10.29.37-PM-1 | 1200x1600 | Oxtail with butter beans, rice and beans |
| Curry Goat | 10.29.37-PM-2 | 1200x1600 | Bone-in curry, rice and beans |
| Curry Chicken | 10.30.33-PM-1 | 1258x1600 | Curried chicken with potato, rice and beans |
| Fried Chicken | 10.28.46-PM | 1200x1600 | Four golden fried pieces, rice and beans |
| BBQ Chicken | 10.30.33-PM | 1415x1600 | Sauced chicken pieces on rice and beans |
| Jerk Chicken Roti | 10.34.29-PM | 1600x1215 | Cut roti with shredded, charred chicken |
| Curry Chicken Roti | 10.34.29-PM-1 | 1600x1259 | Cut roti with curried chicken and potato |
| Chicken Soup | IMG_3770 | 2873x3160 | Soup with dumplings, pumpkin and a whole red pepper |

- The brief's "extra gallery photo" (10.34.29-PM-2) is a smaller copy of the soup photo, so it adds nothing to a gallery.
- 10.29.37-PM is an exact duplicate of the Curry Goat photo.
- That leaves **ten different photos**. The Gallery page needs more from Mitzie.
- Both roti photos are landscape. A 4:5 crop still leaves about 970px of width, below the 1200px target, so they will not be enlarged.
- Published images have camera data removed.

## Prices, read from the old site

| Dish | Regular | Large adds | Large total |
|---|---|---|---|
| Jerk Chicken | $14.99 | +$3.00 | $17.99 |
| Jerk Pork | $14.99 | +$3.00 | $17.99 |
| Oxtail | $20.99 | +$4.50 (from the brief) | $25.49 |
| Curry Goat | $18.99 | +$3.50 | $22.49 |
| Curry Chicken | $14.99 | +$3.00 | $17.99 |
| Fried Chicken | $14.99 | +$3.00 | $17.99 |
| BBQ Chicken | $14.99 | +$3.00 | $17.99 |
| Jerk Chicken Roti | $15.00 | Listed as +0.00, so one size | - |
| Curry Chicken Roti | $15.00 | No Large option, so one size | - |
| Chicken Soup | $8.50 | +$1.99 (from the brief) | $10.49 |

The old menu page lists these ten dishes and no others.

## Logo

`assets-source/logo.jpg` is the copy on the old site: 1340 x 480 on white, exactly as the brief describes. There is also an 835 x 299 transparent PNG.

## What I took from the reference site

Worth matching in quality: price beside the main button, menu search and category links, skip link, a short catering form with a call back.
To stay clear of: dark hero with a circular plate, orbiting add-ons, striped side border, orange and blue, popularity ranks, "Ready in about 15 min". Its first phone screen is mostly dark space with a cookie banner over it. Ours shows food, price and the Day Strip at once.

## Sitemap

Customer:

```
/                     Home
/menu                 Menu for the chosen day
/menu/:slug           Dish (sheet, panel, and real page)
/cart                 Cart (also a drawer)
/checkout             When, How, Your details, Payment
/order/:token         Confirmation
/track                Track an order
/catering             Catering request
/our-story  /gallery  /delivery  /faq  /contact
/account              Email link sign-in, past orders, addresses
/privacy  /terms  /refunds  /allergens  /accessibility  /cookies
404, 500, kitchen closed
```

Admin: `/admin` (Today), `cook-sheet`, `orders`, `calendar`, `menu`, `stock`, `shopping`, `catering`, `delivery`, `customers`, `discounts`, `reports`, `settings`.

## Redirects (301)

| Old | New |
|---|---|
| `/food/bbq-fried-chicken/` | `/menu/bbq-chicken` |
| `/food/jerk-curry-roti/` | `/menu/curry-chicken-roti` |
| `/food/jerk-chicken-large/` | `/menu/jerk-chicken` |
| `/food/:slug/` (others) | `/menu/:slug` if it exists, else `/menu` |
| `/gallery-grid-view/` | `/gallery` |
| `/contact-us/` | `/contact` |

The first three old addresses do not match the dish names, so a plain `/food/:slug` rule would send visitors to missing pages.

## Conflicts in the brief, with my recommendation

| # | Conflict | Recommendation |
|---|---|---|
| C1 | The menu table shows Curry Chicken as "was 16.99", but its sale is unconfirmed. | Show $14.99 with no sale until she confirms. |
| C2 | Orders open until 24h ahead, and free cancellation also ends 24h ahead. A last-minute order can never be cancelled. | Say so plainly before payment. Allow a short grace period only if she agrees. |
| C3 | Payment holds last 15 minutes, but e-Transfers take longer. | Separate, editable e-Transfer hold. Suggest 2 hours, and never later than the 24h cutoff. |
| C4 | A card payment can succeed just after its 15-minute hold ends. | Recheck stock when payment lands: keep the order if portions remain, otherwise refund in full and tell the customer. |
| C5 | 8 orders in each of 7 weekday windows is 56 orders a day, against 20 portions per dish. | Both stay as placeholders until she gives real numbers. |
| C6 | `scheduling.js` is used from phase 2, but the backend comes in phase 4. | Build and test the pure date rules in phase 1. Add stock locking in phase 4. |
| C7 | "One or two days ahead", but dates show 14 days ahead. | Day Strip shows the first week, and scrolls to 14 days. |
| C8 | On Fridays after 4pm, no Saturday window is 24h away, so the next open day is Monday. | Correct behaviour. Day Strip marks Saturday "Ordering closed" rather than "Full". |
| C9 | White text on `#ED1A23` is 4.4:1. Deep red on char is 2.9:1. | Buttons use `#CF111A`. No red text in dark sections. |
