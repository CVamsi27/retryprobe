# Contributing

Please open a small issue first if a new policy changes which requests fail. Include the runtime, client version, configured limit, expected result and a synthetic reproduction. Remove credentials, identifiers, prompts, headers and response bodies.

## Run the checks

Use Python 3.10+ and Node.js 22+. From the repository root run the following commands. The parity tests run the Python CLI from Node.

```sh
python3 -B -m unittest discover -s tests
npm test
npm run test:parity
npm exec --yes --package=typescript@5.9.3 -- tsc --strict --noEmit --target es2022 --module nodenext tests/types.mts
bash scripts/test-install.sh
```

The install check builds both distributions and imports them from a temporary consumer. It needs pip, venv and package registry access for build tools. It checks both CLI exit paths. A diagnostic from the failing fixture is expected.

## Optional SDK tests

Use Python 3.12 and Node.js 24 for the examples. Install dependencies in an isolated checkout. The tests inject in-memory responses, use dummy credentials and never require a provider account.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r examples/requirements-demo.txt
.venv/bin/python -B -m unittest examples.openai_integration
npm install --ignore-scripts --no-save --package-lock=false openai@6.39.0
node --test examples/openai.integration.mjs
```

Keep SDK imports inside examples. Include a passing control and a failing case with any change to retry behavior. Use a feature branch and a pull request.
