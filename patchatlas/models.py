"""A logistic baseline and a two-hidden-layer MLP with reproducible training."""
from functools import lru_cache
from math import exp
from random import Random

from .scanner import Finding, RULES, path_context

# Human-authored triage scenarios. Groups represent different project families.
# Labels express review priority, independent of whether a finding was detected.
CASES = {
    "commerce": "101,src/payments/client.py,1 102,tests/fixtures/mock.py,0 104,deploy/tasks.py,1 105,docs/checksum.py,0 107,src/upload.py,1 108,src/server.py,1 103,examples/tokens.py,0 106,tests/demo.py,0",
    "education": "101,examples/http.py,0 102,src/course/portal.py,1 104,tests/commands.py,0 105,src/auth/login.py,1 107,examples/export.py,0 108,local/preview.py,0 103,src/accounts/reset.py,1 106,src/grades/settings.py,1",
    "health": "101,src/client.py,1 102,docs/example.py,0 104,src/jobs.py,1 105,src/archive.py,0 107,tests/archive.py,0 108,src/clinic/app.py,1 103,src/session/token.py,1 106,src/imports.py,1",
    "developer_tools": "101,tests/client.py,0 102,src/publisher.py,1 104,examples/runner.py,0 105,src/cache.py,0 107,src/build.py,0 108,examples/service.py,0 103,src/auth/cli.py,1 106,src/templates.py,1",
    "community": "101,src/notifications.py,1 102,src/auth/provider.py,1 104,src/backup.py,1 105,examples/legacy.py,0 107,src/attachments.py,1 108,tests/site.py,0 103,src/forum/invite.py,1 106,examples/config.py,0",
    "analytics": "101,docs/collect.py,0 102,examples/env.py,0 104,src/worker.py,1 105,src/security/signing.py,1 107,src/cache.py,0 108,src/dashboard.py,1 103,tests/mocks.py,0 106,src/datasets.py,1",
}


def sigmoid(value):
    return 1 / (1 + exp(-max(-60.0, min(60.0, value))))


def features(finding):
    return [float(finding.severity == "high"), float(finding.nonproduction),
            float(finding.sensitive), *[float(finding.rule == rule) for rule in RULES]]


def rows(names):
    for group in names:
        for case in CASES[group].split():
            number, path, label = case.split(",")
            finding = Finding(f"PA{number}", path, 1, 1, "case", *path_context(path))
            yield features(finding), int(label)


class Network:
    """Dense layers trained with cross-entropy and shuffled stochastic updates."""

    def __init__(self, hidden=(), seed=59):
        sizes = (len(RULES) + 3, *hidden, 1)
        rng = Random(seed)
        self.layers = [
            [[rng.uniform(-0.9, 0.9) / width ** 0.5 for _ in range(width + 1)]
             for _ in range(output)] for width, output in zip(sizes, sizes[1:])
        ]

    def forward(self, vector):
        activations = [vector]
        for layer in self.layers:
            inputs = activations[-1]
            activations.append([sigmoid(sum(w * x for w, x in zip(unit, inputs)) + unit[-1])
                                for unit in layer])
        return activations

    def predict(self, vector):
        return self.forward(vector)[-1][0]

    def fit(self, cases, epochs=200, rate=0.2):
        rng = Random(43)
        cases = list(cases)
        for epoch in range(epochs):
            rng.shuffle(cases)
            step = rate / (1 + epoch / epochs)
            for vector, target in cases:
                activations = self.forward(vector)
                delta = [activations[-1][0] - target]
                for index in range(len(self.layers) - 1, -1, -1):
                    layer = self.layers[index]
                    inputs = activations[index]
                    if index:
                        incoming = [x * (1 - x) * sum(d * unit[j] for d, unit in zip(delta, layer))
                                    for j, x in enumerate(inputs)]
                    for d, unit in zip(delta, layer):
                        for j, x in enumerate(inputs):
                            unit[j] -= step * (d * x + 0.001 * unit[j])
                        unit[-1] -= step * d
                    if index:
                        delta = incoming
        return self


@lru_cache(maxsize=1)
def trained():
    dataset = list(rows(CASES))
    return Network().fit(dataset), Network((10, 6)).fit(dataset)


def score(finding):
    baseline, neural = trained()
    vector = features(finding)
    return baseline.predict(vector), neural.predict(vector)


def benchmark():
    actual, baseline_predictions, neural_predictions = [], [], []
    for holdout in CASES:
        train = list(rows(group for group in CASES if group != holdout))
        test = list(rows([holdout]))
        baseline = Network().fit(train)
        neural = Network((10, 6)).fit(train)
        for vector, label in test:
            actual.append(label)
            baseline_predictions.append(baseline.predict(vector))
            neural_predictions.append(neural.predict(vector))

    def metrics(predictions):
        paired = [(truth, pred >= 0.5) for truth, pred in zip(actual, predictions)]
        tp = sum(truth and pred for truth, pred in paired)
        fp = sum(not truth and pred for truth, pred in paired)
        fn = sum(truth and not pred for truth, pred in paired)
        return {"accuracy": round(sum(truth == pred for truth, pred in paired) / len(actual), 3),
                "f1": round(2 * tp / max(1, 2 * tp + fp + fn), 3),
                "brier": round(sum((p - y) ** 2 for p, y in zip(predictions, actual)) / len(actual), 3)}

    return {"scenario_groups": len(CASES), "authored_cases": len(actual),
            "logistic": metrics(baseline_predictions), "two_hidden_layer_mlp": metrics(neural_predictions)}

