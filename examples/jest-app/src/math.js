function add(a, b) {
  return a + b
}

function isEven(value) {
  return value % 2 === 0
}

function divide(a, b) {
  if (b === 0) {
    throw new Error('division by zero')
  }
  return a / b
}

module.exports = { add, isEven, divide }
