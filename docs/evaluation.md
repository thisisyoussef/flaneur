# Route evaluation

Run from the repository root with Node.js 24.

```sh
node --test tests/route-ranking.test.js
```

The suite runs the [production scorer and ranker](../route-ranking.js) on [synthetic routes and points of interest](../tests/route-ranking.test.js). All eight cases passed.

| Case | Expected output | Observed output |
| --- | --- | --- |
| Place proximity | Count the nearby café and park. Exclude the distant café. | One café and one park. Category scores `0.14` and `0.75`. |
| Fastest-only setting | Return the primary walk by itself. | `direct`. |
| Detour budget | With a `22.5%` budget, admit the `15%` detour and exclude the `25%` detour. | `park`, `direct`. |
| Maximum alternatives | Return three ranked alternatives and the primary walk from five eligible alternatives. | `candidate-1`, `candidate-2`, `candidate-3`, `direct`. |
| Route overlap | Exclude near copies of the primary walk and a better scenic route. | `park`, `direct`. |
| Scenic gain | Exclude a candidate with a score gain of `0.004`. | `direct`. |
| Category preference | Put the park first for greenery and the café route first for cafés. | `park`, `direct` for greenery. `cafes`, `direct` for cafés. |
| Quiet-street preference | Increase the busy-road penalty when quiet streets are selected. | Route score decreases from `0.675` to `0.575` with the same base category score and road exposure. |

The fixtures measure deterministic behavior. A separate evaluation would need recorded provider responses and walks rated by people to measure candidate coverage, agreement with walkers, and response times.
