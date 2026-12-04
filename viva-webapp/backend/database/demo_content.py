"""
Course material for the demo schools (see seed_demo.py): five school subjects, each with
concept notes (become the knowledge graph), flashcards (guided-mode study deck) and a
ready-made 10-question paper (6 MCQ × 1 mark, 3 fill-in × 1 mark, 1 match × 4 marks).
Written by hand, so seeding needs no AI calls.
"""

SUBJECTS = [
    {
        "key": "electricity",
        "title": "Class 10 Physics — Electricity",
        "concepts": [
            ("Electric current", "Electric current is the rate of flow of electric charge: I = Q / t. Its SI unit is the ampere (A); "
             "one ampere is one coulomb of charge passing a point every second. Current is measured with an ammeter, which is "
             "always connected in series with the part of the circuit being measured. By convention current flows from the "
             "positive terminal to the negative terminal, opposite to the flow of electrons."),
            ("Potential difference", "The potential difference between two points is the work done to move a unit charge from one "
             "point to the other: V = W / Q. Its SI unit is the volt (V); one volt is one joule per coulomb. A voltmeter measures "
             "potential difference and is always connected in parallel across the component. A cell or battery maintains the "
             "potential difference that makes charge flow."),
            ("Ohm's law and resistance", "Ohm's law states that, at constant temperature, the current through a conductor is directly "
             "proportional to the potential difference across it: V = I R. R is the resistance, measured in ohms (Ω). The "
             "resistance of a wire is R = ρ L / A: it increases with length L, decreases with cross-sectional area A, and depends "
             "on the material through its resistivity ρ. Doubling the length of a wire doubles its resistance."),
            ("Resistors in series and parallel", "In a series combination the same current flows through every resistor and the total "
             "resistance is the sum: R = R1 + R2 + R3. In a parallel combination every resistor has the same potential difference "
             "and the reciprocals add: 1/R = 1/R1 + 1/R2 + 1/R3, so the total is smaller than the smallest resistor. Household "
             "appliances are connected in parallel so each gets the full mains voltage and can be switched on independently."),
            ("Heating effect and electric power", "When current flows through a resistor, electrical energy turns into heat: H = I² R t "
             "(Joule's law of heating). This effect is used in electric irons, heaters and the fuse, a thin wire that melts and "
             "breaks the circuit when too much current flows. Electric power is the rate of using energy: P = V I = I² R = V² / R, "
             "measured in watts. The commercial unit of energy is the kilowatt hour: 1 kWh = 3.6 × 10⁶ J."),
        ],
        "flashcards": [
            ("Electric current", "What is electric current?", "The rate of flow of charge, I = Q / t, measured in amperes."),
            ("Potential difference", "How is a voltmeter connected in a circuit?", "In parallel, across the component being measured."),
            ("Ohm's law", "State Ohm's law.", "At constant temperature, current is directly proportional to potential difference: V = I R."),
            ("Resistance", "What happens to a wire's resistance if its length doubles?", "It doubles, because R = ρ L / A."),
            ("Parallel circuits", "Why are home appliances wired in parallel?", "Each gets the full voltage and can be switched on or off independently."),
            ("Electric energy", "How many joules are there in 1 kWh?", "3.6 × 10⁶ joules."),
        ],
        "paper": [
            {"type": "mcq", "question": "What is the SI unit of electric current?",
             "options": ["Ampere", "Volt", "Ohm", "Watt"], "correct_index": 0,
             "explanation": "Current is measured in amperes; one ampere is one coulomb per second."},
            {"type": "mcq", "question": "How is an ammeter connected in a circuit?",
             "options": ["In parallel with the component", "In series with the component", "Across the battery only", "Either way, it makes no difference"],
             "correct_index": 1, "explanation": "An ammeter must carry the same current as the component, so it goes in series."},
            {"type": "mcq", "question": "A 6 V battery drives a current of 2 A through a resistor. What is its resistance?",
             "options": ["12 Ω", "0.33 Ω", "3 Ω", "8 Ω"], "correct_index": 2,
             "explanation": "R = V / I = 6 / 2 = 3 Ω."},
            {"type": "mcq", "question": "What is the total resistance of two 4 Ω resistors connected in parallel?",
             "options": ["8 Ω", "2 Ω", "4 Ω", "16 Ω"], "correct_index": 1,
             "explanation": "1/R = 1/4 + 1/4 = 1/2, so R = 2 Ω."},
            {"type": "mcq", "question": "Which change doubles the resistance of a wire?",
             "options": ["Doubling its cross-sectional area", "Halving its length", "Doubling its length", "Cooling it down"],
             "correct_index": 2, "explanation": "R = ρ L / A, so resistance is directly proportional to length."},
            {"type": "mcq", "question": "One kilowatt hour (kWh) of energy is equal to",
             "options": ["1000 J", "3.6 × 10³ J", "6.3 × 10⁶ J", "3.6 × 10⁶ J"], "correct_index": 3,
             "explanation": "1 kWh = 1000 W × 3600 s = 3.6 × 10⁶ J."},
            {"type": "fill_blank", "question": "By Ohm's law, the current through a conductor is directly proportional to the ____ across it at constant temperature.",
             "answer": "potential difference", "alternatives": ["voltage"],
             "explanation": "V = I R: current rises in proportion to the potential difference."},
            {"type": "fill_blank", "question": "An electric ____ is a thin wire that melts and breaks the circuit when too much current flows.",
             "answer": "fuse", "alternatives": [],
             "explanation": "The fuse uses the heating effect of current to protect the circuit."},
            {"type": "fill_blank", "question": "In a series circuit, the same ____ flows through every resistor.",
             "answer": "current", "alternatives": ["electric current"],
             "explanation": "There is only one path in a series circuit, so the current is the same everywhere."},
            {"type": "match", "question": "Match each physical quantity with its SI unit.",
             "left": ["Electric current", "Potential difference", "Resistance", "Electric power"],
             "right": ["Ampere", "Volt", "Ohm", "Watt"],
             "explanation": "Current — ampere, potential difference — volt, resistance — ohm, power — watt."},
        ],
    },
    {
        "key": "cell",
        "title": "Class 9 Biology — The Fundamental Unit of Life",
        "concepts": [
            ("Discovery of the cell", "Robert Hooke first observed cells in 1665 while looking at a thin slice of cork through a simple "
             "microscope; the tiny compartments reminded him of a honeycomb. Anton van Leeuwenhoek later saw free-living cells in pond "
             "water. The cell theory, proposed by Schleiden and Schwann and extended by Virchow, states that all living things are made "
             "of cells, the cell is the basic unit of life, and new cells arise from pre-existing cells."),
            ("Plasma membrane and cell wall", "The plasma membrane is the outer covering of every cell. It is selectively permeable: it "
             "lets some substances in and out and keeps others back. Small molecules move by diffusion, and water moves by osmosis. "
             "Plant cells have an extra rigid cell wall outside the membrane, made mainly of cellulose, which gives strength and "
             "protects the cell from bursting in dilute solutions."),
            ("Nucleus", "The nucleus controls the activities of the cell and holds the genetic material, DNA, packed into chromosomes. "
             "It is surrounded by a double nuclear membrane with pores. Organisms such as bacteria, whose cells lack a membrane-bound "
             "nucleus, are called prokaryotes; cells with a well-defined nucleus are eukaryotic."),
            ("Mitochondria and plastids", "Mitochondria are known as the powerhouse of the cell: they release energy from food during "
             "respiration and store it as ATP. Plastids are found only in plant cells. Chloroplasts are plastids that contain the green "
             "pigment chlorophyll, which traps light energy for photosynthesis."),
            ("Other cell organelles", "Ribosomes are the sites of protein synthesis. The endoplasmic reticulum forms a network for "
             "transport, and the Golgi apparatus packages and dispatches materials. Lysosomes contain digestive enzymes and are called "
             "the suicide bags of the cell because they can digest the cell itself when it is damaged. Vacuoles store water and wastes; "
             "plant cells have one large central vacuole."),
        ],
        "flashcards": [
            ("Discovery", "Who first observed cells, and in what?", "Robert Hooke, in a thin slice of cork, in 1665."),
            ("Plasma membrane", "Why is the plasma membrane called selectively permeable?", "It allows only some substances to pass through it."),
            ("Cell wall", "What is the plant cell wall made of?", "Mainly cellulose."),
            ("Mitochondria", "Why are mitochondria called the powerhouse of the cell?", "They release energy from food and store it as ATP."),
            ("Lysosomes", "Why are lysosomes called suicide bags?", "Their enzymes can digest the cell itself if it is damaged."),
            ("Prokaryotes", "What is a prokaryote?", "An organism whose cells lack a membrane-bound nucleus, such as bacteria."),
        ],
        "paper": [
            {"type": "mcq", "question": "Who first observed cells in a thin slice of cork?",
             "options": ["Anton van Leeuwenhoek", "Robert Hooke", "Robert Brown", "Matthias Schleiden"], "correct_index": 1,
             "explanation": "Robert Hooke described cork cells in 1665."},
            {"type": "mcq", "question": "Which organelle is known as the powerhouse of the cell?",
             "options": ["Ribosome", "Golgi apparatus", "Mitochondrion", "Lysosome"], "correct_index": 2,
             "explanation": "Mitochondria release energy from food and store it as ATP."},
            {"type": "mcq", "question": "Which structure is found in plant cells but not in animal cells?",
             "options": ["Cell wall", "Plasma membrane", "Mitochondria", "Ribosomes"], "correct_index": 0,
             "explanation": "Only plant cells have a rigid cellulose cell wall."},
            {"type": "mcq", "question": "Where does protein synthesis take place in a cell?",
             "options": ["Lysosomes", "Vacuoles", "Centrosome", "Ribosomes"], "correct_index": 3,
             "explanation": "Ribosomes are the sites of protein synthesis."},
            {"type": "mcq", "question": "Why are lysosomes called the suicide bags of the cell?",
             "options": ["They store water and wastes", "Their enzymes can digest the cell itself", "They make ATP", "They contain chlorophyll"],
             "correct_index": 1, "explanation": "When a cell is damaged, lysosomes may burst and their enzymes digest it."},
            {"type": "mcq", "question": "Organisms whose cells lack a membrane-bound nucleus are called",
             "options": ["Eukaryotes", "Protists", "Prokaryotes", "Fungi"], "correct_index": 2,
             "explanation": "Bacteria are prokaryotes: their genetic material is not enclosed in a nuclear membrane."},
            {"type": "fill_blank", "question": "The plasma membrane is ____ because it lets only some substances pass through it.",
             "answer": "selectively permeable", "alternatives": ["semi-permeable", "semipermeable"],
             "explanation": "It controls what enters and leaves the cell."},
            {"type": "fill_blank", "question": "Chloroplasts contain the green pigment ____, which traps light energy for photosynthesis.",
             "answer": "chlorophyll", "alternatives": [],
             "explanation": "Chlorophyll absorbs light energy used to make food."},
            {"type": "fill_blank", "question": "The cell wall of a plant cell is made mainly of ____.",
             "answer": "cellulose", "alternatives": [],
             "explanation": "Cellulose gives the plant cell wall its strength."},
            {"type": "match", "question": "Match each cell organelle with its function.",
             "left": ["Nucleus", "Golgi apparatus", "Vacuole", "Chloroplast"],
             "right": ["Controls the cell's activities", "Packages and dispatches materials", "Stores water and wastes", "Carries out photosynthesis"],
             "explanation": "Each organelle has one main job in the cell."},
        ],
    },
    {
        "key": "periodic",
        "title": "Class 10 Chemistry — Periodic Classification of Elements",
        "concepts": [
            ("Early attempts at classification", "Döbereiner grouped elements into triads of three, where the atomic mass of the middle "
             "element was about the average of the other two, for example lithium, sodium and potassium. Newlands' law of octaves "
             "arranged elements by increasing atomic mass and noticed that every eighth element had properties similar to the first, "
             "like the notes of music; it worked only up to calcium."),
            ("Mendeleev's periodic table", "Mendeleev arranged the 63 known elements in order of increasing atomic mass and grouped "
             "elements with similar properties. He left gaps for undiscovered elements and predicted their properties: eka-aluminium "
             "was later discovered as gallium, and eka-silicon as germanium. His table could not give a fixed position to hydrogen "
             "or explain isotopes."),
            ("The modern periodic law", "Henry Moseley showed that atomic number, not atomic mass, is the fundamental property of an "
             "element. The modern periodic law states that the properties of elements are a periodic function of their atomic number. "
             "The modern periodic table has 18 vertical columns called groups and 7 horizontal rows called periods."),
            ("Trends in the periodic table", "Across a period from left to right, atomic size decreases because the nuclear charge "
             "increases and pulls the electrons closer; metallic character also decreases. Down a group, atomic size increases "
             "because new shells are added, and metallic character increases. Elements in the same group have the same number of "
             "valence electrons and therefore the same valency."),
            ("Important groups", "Group 1 elements such as lithium, sodium and potassium are the alkali metals: soft, very reactive "
             "metals. Group 17 elements such as fluorine, chlorine, bromine and iodine are the halogens: reactive non-metals. "
             "Group 18 elements such as helium, neon and argon are the noble gases, which are very unreactive because their outer "
             "shells are full."),
        ],
        "flashcards": [
            ("Döbereiner", "What is a Döbereiner triad?", "Three similar elements where the middle one's atomic mass is about the average of the other two."),
            ("Newlands", "What did Newlands' law of octaves say?", "Every eighth element has properties similar to the first."),
            ("Mendeleev", "What was eka-aluminium discovered as?", "Gallium."),
            ("Modern periodic law", "What is the basis of the modern periodic table?", "Atomic number (Moseley)."),
            ("Trends", "How does atomic size change across a period?", "It decreases from left to right."),
            ("Noble gases", "Why are noble gases unreactive?", "Their outer electron shells are full."),
        ],
        "paper": [
            {"type": "mcq", "question": "Elements in the modern periodic table are arranged in order of increasing",
             "options": ["atomic mass", "atomic number", "number of neutrons", "density"], "correct_index": 1,
             "explanation": "Moseley showed atomic number is the fundamental property of an element."},
            {"type": "mcq", "question": "How many groups are there in the modern periodic table?",
             "options": ["7", "8", "16", "18"], "correct_index": 3,
             "explanation": "There are 18 groups (columns) and 7 periods (rows)."},
            {"type": "mcq", "question": "Moving from left to right across a period, atomic size generally",
             "options": ["decreases", "increases", "stays the same", "first doubles, then halves"], "correct_index": 0,
             "explanation": "Rising nuclear charge pulls the electrons closer to the nucleus."},
            {"type": "mcq", "question": "Which group contains the noble gases?",
             "options": ["Group 1", "Group 2", "Group 17", "Group 18"], "correct_index": 3,
             "explanation": "Helium, neon and argon are in group 18."},
            {"type": "mcq", "question": "Mendeleev's eka-aluminium was later discovered as",
             "options": ["Germanium", "Scandium", "Gallium", "Aluminium"], "correct_index": 2,
             "explanation": "Gallium matched the properties Mendeleev predicted for eka-aluminium."},
            {"type": "mcq", "question": "Lithium, sodium and potassium belong to the",
             "options": ["alkali metals", "halogens", "noble gases", "transition metals"], "correct_index": 0,
             "explanation": "They are the group 1 alkali metals."},
            {"type": "fill_blank", "question": "Newlands' law of ____ stated that every eighth element had properties similar to the first.",
             "answer": "octaves", "alternatives": [],
             "explanation": "Newlands compared the pattern to the eight notes of music."},
            {"type": "fill_blank", "question": "Henry ____ showed that atomic number is the fundamental property of an element.",
             "answer": "Moseley", "alternatives": [],
             "explanation": "His work led to the modern periodic law."},
            {"type": "fill_blank", "question": "Chlorine, bromine and iodine belong to group 17, the ____.",
             "answer": "halogens", "alternatives": ["halogen"],
             "explanation": "Group 17 elements are called halogens."},
            {"type": "match", "question": "Match each scientist with their contribution to classification.",
             "left": ["Döbereiner", "Newlands", "Mendeleev", "Moseley"],
             "right": ["Triads", "Law of octaves", "Table by atomic mass", "Atomic number as the basis"],
             "explanation": "Each scientist moved classification a step forward."},
        ],
    },
    {
        "key": "linear",
        "title": "Class 10 Mathematics — Pair of Linear Equations",
        "concepts": [
            ("Linear equations in two variables", "A linear equation in two variables has the form ax + by + c = 0, where a and b are "
             "not both zero. Every pair (x, y) that makes the equation true is a solution, and such an equation has infinitely many "
             "solutions. The graph of a linear equation in two variables is a straight line, and every point on the line is a solution."),
            ("Graphical method", "Two linear equations drawn on the same graph give two lines. If the lines intersect at one point, the "
             "pair has exactly one solution and is called consistent. If the lines are parallel, there is no solution and the pair is "
             "inconsistent. If the lines coincide, there are infinitely many solutions and the pair is dependent (and consistent)."),
            ("Ratio test", "For a1x + b1y + c1 = 0 and a2x + b2y + c2 = 0: if a1/a2 ≠ b1/b2 the lines intersect (unique solution); if "
             "a1/a2 = b1/b2 ≠ c1/c2 the lines are parallel (no solution); if a1/a2 = b1/b2 = c1/c2 the lines coincide (infinitely many "
             "solutions)."),
            ("Substitution method", "In the substitution method, one equation is solved for one variable, and that expression is "
             "substituted into the other equation, leaving an equation in one variable. For x + y = 10 and x − y = 2, x = 10 − y gives "
             "10 − 2y = 2, so y = 4 and x = 6."),
            ("Elimination method", "In the elimination method, the equations are multiplied by suitable numbers so that the "
             "coefficients of one variable become equal, and then they are added or subtracted to remove that variable. Adding "
             "x + y = 10 and x − y = 2 gives 2x = 12, so x = 6."),
        ],
        "flashcards": [
            ("Graph", "What is the graph of a linear equation in two variables?", "A straight line."),
            ("Solutions", "How many solutions does one linear equation in two variables have?", "Infinitely many."),
            ("Parallel lines", "What does a pair of parallel lines tell you?", "The equations have no solution — the pair is inconsistent."),
            ("Ratio test", "When do two lines intersect at exactly one point?", "When a1/a2 ≠ b1/b2."),
            ("Substitution", "What is the first step of the substitution method?", "Solve one equation for one variable."),
            ("Elimination", "What is the idea behind elimination?", "Make one variable's coefficients equal, then add or subtract to remove it."),
        ],
        "paper": [
            {"type": "mcq", "question": "What is the graph of a linear equation in two variables?",
             "options": ["A parabola", "A circle", "A straight line", "A single point"], "correct_index": 2,
             "explanation": "Every linear equation in two variables gives a straight line."},
            {"type": "mcq", "question": "How many solutions does the equation 2x + 3y = 6 have?",
             "options": ["Exactly one", "Exactly two", "None", "Infinitely many"], "correct_index": 3,
             "explanation": "Every point on its line is a solution."},
            {"type": "mcq", "question": "Solve: x + y = 10 and x − y = 2.",
             "options": ["x = 6, y = 4", "x = 4, y = 6", "x = 8, y = 2", "x = 5, y = 5"], "correct_index": 0,
             "explanation": "Adding gives 2x = 12, so x = 6 and y = 4."},
            {"type": "mcq", "question": "If a1/a2 = b1/b2 ≠ c1/c2, the two lines are",
             "options": ["intersecting", "parallel", "coincident", "perpendicular"], "correct_index": 1,
             "explanation": "Equal slopes but different intercepts give parallel lines with no solution."},
            {"type": "mcq", "question": "Which point lies on the line 2x − y = 4?",
             "options": ["(1, 2)", "(2, 1)", "(3, 2)", "(0, 4)"], "correct_index": 2,
             "explanation": "2 × 3 − 2 = 4."},
            {"type": "mcq", "question": "A pair of linear equations with exactly one solution is called",
             "options": ["consistent", "inconsistent", "parallel", "undefined"], "correct_index": 0,
             "explanation": "A pair with at least one solution is consistent."},
            {"type": "fill_blank", "question": "In the ____ method, one equation is solved for a variable and the result is put into the other equation.",
             "answer": "substitution", "alternatives": [],
             "explanation": "Substituting leaves one equation in one variable."},
            {"type": "fill_blank", "question": "If x = 2 and y = 3, then 3x + 2y equals ____.",
             "answer": "12", "alternatives": ["twelve"],
             "explanation": "3 × 2 + 2 × 3 = 6 + 6 = 12."},
            {"type": "fill_blank", "question": "Two coincident lines have ____ many solutions in common.",
             "answer": "infinitely", "alternatives": [],
             "explanation": "Coincident lines share every point."},
            {"type": "match", "question": "Match each term with what it means.",
             "left": ["Consistent pair", "Inconsistent pair", "Intersecting lines", "Coincident lines"],
             "right": ["Has at least one solution", "Has no solution", "Meet at exactly one point", "Share every point"],
             "explanation": "Consistency is about whether a solution exists; the lines show how many."},
        ],
    },
    {
        "key": "dsa",
        "title": "Computer Science — Introduction to Data Structures",
        "concepts": [
            ("Arrays", "An array stores elements of the same type in contiguous memory locations. Any element can be read directly "
             "by its index in constant time, O(1). The size of a basic array is fixed when it is created, and inserting or deleting "
             "in the middle needs the other elements to be shifted, which takes O(n) time."),
            ("Linked lists", "A linked list is a chain of nodes; each node stores data and a pointer (reference) to the next node. "
             "A linked list can grow and shrink easily, and inserting at the head takes O(1) time, but reaching the k-th element "
             "means walking from the head, which takes O(n) time."),
            ("Stacks", "A stack is a Last In, First Out (LIFO) structure. Adding an element on top is called push and removing the top "
             "element is called pop. Stacks are used for undo in editors, for checking balanced brackets and for managing function "
             "calls in a program."),
            ("Queues", "A queue is a First In, First Out (FIFO) structure. Elements are added at the rear (enqueue) and removed from the "
             "front (dequeue). Queues are used for printer jobs, CPU scheduling and the breadth-first search of a graph."),
            ("Binary search and search trees", "Binary search finds a value in a sorted array by repeatedly halving the search range, "
             "taking O(log n) time, while linear search takes O(n). In a binary search tree, every value in a node's left subtree is "
             "smaller than the node and every value in the right subtree is larger, so searching follows a single path from the root."),
        ],
        "flashcards": [
            ("Arrays", "How long does reading an array element by index take?", "Constant time, O(1)."),
            ("Linked lists", "What does each node of a singly linked list store?", "Data and a pointer to the next node."),
            ("Stacks", "What order does a stack follow?", "Last In, First Out (LIFO)."),
            ("Queues", "Name two uses of a queue.", "Printer jobs and CPU scheduling (also breadth-first search)."),
            ("Binary search", "What does binary search need?", "A sorted array."),
            ("BST", "Where are smaller values stored in a binary search tree?", "In the left subtree."),
        ],
        "paper": [
            {"type": "mcq", "question": "Which order does a stack follow?",
             "options": ["FIFO", "LIFO", "Random order", "Priority order"], "correct_index": 1,
             "explanation": "The last element pushed is the first one popped."},
            {"type": "mcq", "question": "How long does it take to read an array element by its index?",
             "options": ["O(n)", "O(log n)", "O(1)", "O(n²)"], "correct_index": 2,
             "explanation": "Array elements sit in contiguous memory, so the address is computed directly."},
            {"type": "mcq", "question": "Which data structure best models jobs waiting for a printer?",
             "options": ["Queue", "Stack", "Binary tree", "Hash map"], "correct_index": 0,
             "explanation": "Print jobs are served first come, first served — a queue."},
            {"type": "mcq", "question": "Binary search can only be used when the array is",
             "options": ["empty", "of even length", "stored as a linked list", "sorted"], "correct_index": 3,
             "explanation": "Halving the range only works if the values are in order."},
            {"type": "mcq", "question": "In a binary search tree, values smaller than a node are stored in its",
             "options": ["left subtree", "right subtree", "parent", "any leaf"], "correct_index": 0,
             "explanation": "Smaller values go left, larger values go right."},
            {"type": "mcq", "question": "What is the main advantage of a linked list over an array?",
             "options": ["Faster access by index", "It can grow and shrink easily", "Less memory per element", "It is always sorted"],
             "correct_index": 1, "explanation": "Nodes can be added or removed without shifting other elements."},
            {"type": "fill_blank", "question": "Adding an element to the top of a stack is called a ____ operation.",
             "answer": "push", "alternatives": [],
             "explanation": "Push adds to the top; pop removes from the top."},
            {"type": "fill_blank", "question": "Each node of a singly linked list stores data and a ____ to the next node.",
             "answer": "pointer", "alternatives": ["reference", "link"],
             "explanation": "The pointer links each node to the one after it."},
            {"type": "fill_blank", "question": "Breadth-first search of a graph uses a ____ to keep track of the nodes still to visit.",
             "answer": "queue", "alternatives": [],
             "explanation": "BFS visits nodes level by level, in FIFO order."},
            {"type": "match", "question": "Match each data structure with a typical use.",
             "left": ["Stack", "Queue", "Array", "Binary search tree"],
             "right": ["Undo in a text editor", "CPU job scheduling", "Marks of 40 students by roll number", "Fast lookup of sorted data"],
             "explanation": "Each structure suits a different access pattern."},
        ],
    },
]

TYPE_MARKS = {"mcq": 1, "fill_blank": 1, "match": 4}

# Plausible wrong answers students type for each fill-in (by answer)
WRONG_FILL = {
    "potential difference": ["resistance", "power", "charge"],
    "fuse": ["switch", "resistor", "bulb"],
    "current": ["voltage", "resistance"],
    "selectively permeable": ["permeable", "impermeable", "rigid"],
    "chlorophyll": ["chloroplast", "carotene", "xylem"],
    "cellulose": ["protein", "chitin", "lipid"],
    "octaves": ["triads", "periods"],
    "Moseley": ["Mendeleev", "Newlands", "Dalton"],
    "halogens": ["noble gases", "alkali metals"],
    "substitution": ["elimination", "graphical", "cross multiplication"],
    "12": ["13", "10", "11"],
    "infinitely": ["no", "two", "exactly"],
    "push": ["pop", "insert", "enqueue"],
    "pointer": ["value", "index", "address"],
    "queue": ["stack", "tree", "list"],
}
