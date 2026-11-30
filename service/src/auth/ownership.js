// Layer 3 ownership predicates, one per resource
// Responsibility: Answers "may this principal access this object?"
// Why it is separate: Ownership rules can be read without reading 
// handlers, and tested without HTTP.

