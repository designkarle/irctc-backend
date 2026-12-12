// Every topic has a schema, so a new topic can't quietly skip the contract.
const { KAFKA_TOPICS } = require('../shared/constants/kafka-topics');
const { schemas } = require('./events');

const topics = Object.values(KAFKA_TOPICS).filter((t) => !t.startsWith('dlq.'));

test('every non-DLQ topic has a contract', () => {
     const missing = topics.filter((t) => !schemas[t]);
     expect(missing).toEqual([]);
});

test('no contract for a topic that does not exist (catches typos)', () => {
     const orphaned = Object.keys(schemas).filter((t) => !topics.includes(t));
     expect(orphaned).toEqual([]);
});
