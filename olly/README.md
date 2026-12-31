# Use it with Olly

[Olly](https://coralogix.com/docs/user-guides/olly/) is the Coralogix observability agent. These two files teach her a way to debug. This is a personal project, not an official Coralogix one.

1. **Skill:** in Olly, open **Skills**, choose **+ New skill**, then **Upload a file**, and pick [debug-incident.md](debug-incident.md).
2. **Rules:** add the lines from [rules.md](rules.md) as [rules](https://coralogix.com/docs/user-guides/olly/rules/) and change them to fit your system.

Then ask about a real symptom: `/debug-incident checkout is failing for some users since 14:22`.

The pages in [context](../context) are a good source for what to tell her about your services.

**State:** written from the public Coralogix documentation on 31 December 2026. Not tested on a live tenant yet.
