# Design

Follow adopted ARCHITECTURE.md for new or modified work. Code shows reality; ADRs explain why and when to revisit. A migration needs its own scope. Offer opinions where direction is missing; don't universalize a pattern.

Keep domain decisions pure. The functional core returns values describing effects; the imperative shell executes them. This makes decisions reproducible without external state.

Parse inputs at boundaries into semantic types that enforce invariants. A renamed primitive cannot exclude invalid states; a primitive without domain meaning needs no wrapper.

Represent expected failures as typed values with stable codes, context and causes so callers can recover without parsing prose. Bound retries and make cleanup repeatable because interruption can leave partial effects.
