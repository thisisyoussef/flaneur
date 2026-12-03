# Flâneur

[![CI](https://github.com/thisisyoussef/flaneur/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/thisisyoussef/flaneur/actions/workflows/ci.yml)

A walking route can be worth a few extra minutes if it passes a park, a café, or the waterfront. Flâneur shows the fastest option alongside up to three scenic alternatives. Set a detour budget and pick what you want to pass. The route cards show the time cost and the places behind each suggestion.

[Open the live demo](https://thisisyoussef.github.io/flaneur/) · [Try a walk in Central Park](https://thisisyoussef.github.io/flaneur/?from=40.76805,-73.98189&to=40.77943,-73.96315&fromName=Columbus%20Circle&toName=Metropolitan%20Museum%20of%20Art)

## Architecture

```mermaid
flowchart LR
    Input["Start and destination"] --> Search["Browser route search"]
    Search --> Providers["Walking routes and nearby places"]
    Providers --> Google["Google Routes and Places"]
    Providers --> OSM["OSRM and Overpass fallback"]
    Providers --> Candidates["Baseline and waypoint routes"]
    Candidates --> Rank["Score places near each route"]
    Prefs["Preferences and detour budget"] --> Rank
    Rank --> Picks["Rank and filter similar routes"]
    Picks --> View["Route cards and map"]
    View --> Handoff["Google Maps walking directions"]
```

The static web app resolves addresses with Google Places or Photon and draws the map with Google Maps or Leaflet and OpenStreetMap tiles. GitHub Pages serves the web assets. The iOS shell loads the same site in a WKWebView. [Web search](app.js) · [Google adapter](google.js) · [iOS shell](ios/Flaneur/MapScreen.swift)

## How to run

Use Node.js 24 and Python 3.

```sh
npm ci
npm run build -- --allow-no-key
python3 -m http.server 8080 --directory dist
```

Open [localhost:8080](http://localhost:8080/). This build uses the OpenStreetMap stack when `GOOGLE_MAPS_API_KEY` is unset. For Google Maps, export `GOOGLE_MAPS_API_KEY` with a browser key allowed for your local referrer, then run `npm run build`. The build writes `dist/config.js` with the same shape as [config.example.js](config.example.js).

## Evals and results

All eight cases in the [routing eval](docs/evaluation.md) passed. The synthetic routes check point-of-interest scoring and which routes survive the time, score, and overlap filters. Field checks of scenic preference and provider performance remain open. [Routing fixtures](tests/route-ranking.test.js)

Run `npm test` for the Node.js suite and `npm run lint` for ESLint. The [CI workflow](.github/workflows/ci.yml) runs both checks and builds the site with the OpenStreetMap configuration on pull requests. The badge follows `main`.

## Design decisions

- **Use waypoint candidates.** Starting with a provider's walking routes and trying up to six nearby anchors bounds the search. It can miss a better route that passes through a place outside the sample. [Candidate generation](app.js)
- **Show the reason for a detour.** The score uses nearby places by category and normalizes for route length. Cards show the named stops and added time. Provider coverage and approximate distance checks affect what the app counts. [Scoring and ranking](route-ranking.js)
- **Keep the baseline visible.** The slider and preference chips rerank the candidates already available. Routes with little score improvement or too much geometric overlap are dropped. Google Maps can recompute the path when it takes over walking directions. [Ranking](route-ranking.js) · [Handoff](app.js)

## Deployment and Maps key

Set the repository Actions secret `GOOGLE_MAPS_API_KEY` in **Settings → Secrets and variables → Actions**. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The workflow builds and deploys from `main` after lint and tests pass. A production build requires the secret before uploading Pages assets.

Google Maps receives the key in the browser. In Google Cloud Console, restrict the production browser key to the site's HTTP referrers (`https://thisisyoussef.github.io/flaneur/*`) and to Maps JavaScript API, Places API (New), and Routes API. The old key remains in Git history. Youssef should restrict it if it is still active, or rotate it and revoke the old key after verifying the replacement.

## What's next

- Record walking routes in several neighborhoods and compare the ranking with walkers' choices.
- Measure time to first route and test each provider fallback with recorded responses.

[MIT license](LICENSE) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
