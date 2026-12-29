/** Tests run with demo data available, as a labs build does, so `reset()` gives them a world to work on. */
import { installDemo } from '../src/state/demo';
import { demoWorldSource } from '../src/state/demo-world';

installDemo(demoWorldSource);
