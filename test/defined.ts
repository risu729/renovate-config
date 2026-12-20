const missing = (description: string): never => {
  throw new Error(`${description} is missing`);
};

// Returns a value a test depends on, so that the type checker knows it exists.
const defined = <Value>(value: Value | undefined, description: string): Value =>
  value ?? missing(description);

export default defined;
