# Behaviour and approval

Only humans approve behaviour. Label proposals and ask the user about unresolved actors, rules, data sources, failures or conflicts with the model. A plausible guess can become an unintended contract.

For modelled work, require human `meta.Approved: true` on the slice before tests or implementation and again at delivery. Validation proves structure, not consent. Review leaves approval untouched; changes to behaviour or dependencies invalidate approval on affected slices because the decision has changed.
