"""Compiler and stack VM for a bounded, typed release-policy language.

program := ('deny' 'if' expr 'because' JSON_STRING NEWLINE)*
expr := and_expr ('or' and_expr)*
and_expr := unary ('and' unary)*
unary := 'not' unary | '(' expr ')' | FIELD OP LITERAL
"""
import json
import math
import re


FIELDS = {"severity": int, "score": float, "rule": str, "nonproduction": bool, "sensitive": bool}
SEVERITY = {"low": 1, "medium": 2, "high": 3}
TOKEN = re.compile(r'\s+|"(?:[^"\\]|\\.)*"|\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*|==|!=|>=|<=|[<>()]')
OPERATORS = {"==", "!=", "<", ">", "<=", ">="}
DEFAULT = 'deny if severity >= high and nonproduction == false because "Review high-severity production findings."'


class PolicyError(ValueError):
    pass


class Parser:
    def __init__(self, line, number):
        self.tokens = []
        end = 0
        for match in TOKEN.finditer(line):
            if match.start() != end:
                raise PolicyError(f"Line {number}, column {end + 1}: invalid token")
            if not match.group().isspace():
                self.tokens.append(match.group())
            end = match.end()
        if end != len(line) or len(self.tokens) > 150:
            raise PolicyError(f"Line {number}: invalid or oversized statement")
        self.index = 0
        self.number = number
        self.code = []

    def fail(self, message):
        raise PolicyError(f"Line {self.number}: {message}")

    def peek(self):
        return self.tokens[self.index] if self.index < len(self.tokens) else None

    def take(self, expected=None):
        token = self.peek()
        if token is None or (expected is not None and token != expected):
            self.fail(f"expected {expected or 'a token'}, got {token or 'end of statement'}")
        self.index += 1
        return token

    def expression(self):
        self.conjunction()
        while self.peek() == "or":
            self.take("or")
            self.conjunction()
            self.code.append(("OR", None))

    def conjunction(self):
        self.unary()
        while self.peek() == "and":
            self.take("and")
            self.unary()
            self.code.append(("AND", None))

    def unary(self):
        if self.peek() == "not":
            self.take("not")
            self.unary()
            self.code.append(("NOT", None))
        elif self.peek() == "(":
            self.take("(")
            self.expression()
            self.take(")")
        else:
            self.comparison()

    def string(self, token):
        try:
            if token.startswith('"'):
                return json.loads(token)
        except ValueError:
            pass
        self.fail("expected a valid quoted string")

    def comparison(self):
        field, operator, token = self.take(), self.take(), self.take()
        if field not in FIELDS or operator not in OPERATORS:
            self.fail("expected a supported field and comparison")
        kind = FIELDS[field]
        if kind in {str, bool} and operator not in {"==", "!="}:
            self.fail(f"{field} supports only == and !=")
        if kind is str:
            value = self.string(token)
        elif kind is bool and token in {"true", "false"}:
            value = token == "true"
        elif kind is int and token in SEVERITY:
            value = SEVERITY[token]
        elif kind is float and re.fullmatch(r"\d+(?:\.\d+)?", token):
            value = float(token)
            if not math.isfinite(value) or not 0 <= value <= 1:
                self.fail("score must be in [0, 1]")
        else:
            self.fail(f"invalid literal for {field}")
        self.code.extend((("LOAD", field), ("PUSH", value), ("COMPARE", operator)))

    def statement(self):
        self.take("deny")
        self.take("if")
        self.expression()
        self.take("because")
        message = self.string(self.take())
        if not message.strip() or self.peek() is not None:
            self.fail("expected a nonempty reason and end of statement")
        return tuple(self.code), message


def compile_policy(source):
    if len(source) > 16_000:
        raise PolicyError("Policy exceeds 16,000 characters")
    return tuple(Parser(line, number).statement()
                 for number, line in enumerate(source.splitlines(), 1)
                 if line.strip() and not line.lstrip().startswith("#"))


def evaluate(program, context):
    reasons = []
    for instructions, reason in program:
        stack = []
        for opcode, operand in instructions:
            if opcode == "LOAD":
                stack.append(context[operand])
            elif opcode == "PUSH":
                stack.append(operand)
            elif opcode == "NOT":
                stack.append(not stack.pop())
            else:
                right, left = stack.pop(), stack.pop()
                if opcode == "AND":
                    stack.append(left and right)
                elif opcode == "OR":
                    stack.append(left or right)
                else:
                    stack.append(compare(left, right, operand))
        if stack.pop():
            reasons.append(reason)
    return reasons


def compare(left, right, operator):
    if operator == "==":
        return left == right
    if operator == "!=":
        return left != right
    if operator == ">":
        return left > right
    if operator == ">=":
        return left >= right
    if operator == "<":
        return left < right
    return left <= right

