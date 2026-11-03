/** Real product photography from Unsplash (Unsplash License). Credits in public/demo/CREDITS.md. */
export interface Photo { src: string; alt: string; by: string; source: string }
export const PHOTOS: Record<string, Photo[]> = {
  microscope: [
    { src: '/demo/microscope.jpg', alt: 'A white stereo microscope on a clean white background', by: 'Pawel Czerwinski', source: 'https://unsplash.com/photos/JdtUKqGdqw8' },
    { src: '/demo/microscope-2.jpg', alt: 'Close-up of microscope objective lenses above the stage', by: 'Logan Gutierrez', source: 'https://unsplash.com/photos/Rl9bIWKCVF0' },
  ],
  beakers: [
    { src: '/demo/beakers.jpg', alt: 'Three clear glass beakers on a white bench', by: 'Hans Reniers', source: 'https://unsplash.com/photos/lQGJCMY5qcM' },
    { src: '/demo/beakers-2.jpg', alt: 'A gloved hand pouring purple liquid into a glass flask', by: 'Louis Reed', source: 'https://unsplash.com/photos/JeInkKlI2Po' },
  ],
  'test-tubes': [
    { src: '/demo/test-tubes.jpg', alt: 'Test tubes of coloured liquids standing in a clear rack', by: 'Ryan Zazueta', source: 'https://unsplash.com/photos/-lulun7F32c' },
    { src: '/demo/test-tubes-2.jpg', alt: 'Rows of capped sample tubes in a green rack', by: 'Nathan Rimoux', source: 'https://unsplash.com/photos/QHBtGNo580Y' },
  ],
  'safety-goggles': [
    { src: '/demo/safety-goggles.jpg', alt: 'Clear safety glasses resting on a pale blue mask', by: 'Mier Chen', source: 'https://unsplash.com/photos/Bebn0qrGEfM' },
    { src: '/demo/safety-goggles-2.jpg', alt: 'Protective safety glasses on a metal surface', by: 'jun chengyu', source: 'https://unsplash.com/photos/MDz-mVoVY9o' },
  ],
  'lab-balance': [
    { src: '/demo/lab-balance.jpg', alt: 'A vintage balance scale with brass weighing pans', by: 'Piret Ilver', source: 'https://unsplash.com/photos/98MbUldcDJY' },
  ],
  'anatomy-model': [
    { src: '/demo/anatomy-model.jpg', alt: 'A full human skeleton model against a teal wall', by: 'Daniel Dan', source: 'https://unsplash.com/photos/4kONZPakuaA' },
    { src: '/demo/anatomy-model-2.jpg', alt: 'An anatomy torso model showing muscles and ribs', by: 'Nhia Moua', source: 'https://unsplash.com/photos/F4cJtI7HCMw' },
  ],
  'bunsen-burner': [
    { src: '/demo/bunsen-burner.jpg', alt: 'Three conical flasks filled with blue, green and red liquid', by: 'Alex', source: 'https://unsplash.com/photos/yS3XM9qx3hQ' },
  ],
  'petri-dishes': [
    { src: '/demo/petri-dishes.jpg', alt: 'A clear petri dish and glass tubes on a white table', by: 'Girl with red hat', source: 'https://unsplash.com/photos/dst8x5ScJPE' },
    { src: '/demo/petri-dishes-2.jpg', alt: 'Bacterial colonies growing in a culture dish', by: 'GUY GRANDJEAN', source: 'https://unsplash.com/photos/b5wbCTg4vUI' },
  ],
  'cricket-bat': [
    { src: '/demo/cricket-bat.jpg', alt: 'A cricket bat leaning against a stone wall', by: 'Village Cricket Co', source: 'https://unsplash.com/photos/KGrQ_DNABik' },
  ],
  'cricket-balls': [
    { src: '/demo/cricket-balls.jpg', alt: 'A red leather cricket ball on a blue surface', by: 'Manoj Poosam', source: 'https://unsplash.com/photos/MEAJYtPyrOc' },
    { src: '/demo/cricket-balls-2.jpg', alt: 'A worn red cricket ball in the grass', by: 'Alessandro Bogliari', source: 'https://unsplash.com/photos/oDs_AxeR5g4' },
  ],
  football: [
    { src: '/demo/football.jpg', alt: 'A black and white football on green grass', by: 'Wesley Tingey', source: 'https://unsplash.com/photos/dKCKiC0BQtU' },
    { src: '/demo/football-2.jpg', alt: 'A football resting by the goal net', by: 'Jack Monach', source: 'https://unsplash.com/photos/5gcM189YA7o' },
  ],
  basketball: [
    { src: '/demo/basketball.jpg', alt: 'Close-up of an orange basketball', by: 'Kylie Osullivan', source: 'https://unsplash.com/photos/BfaBLVCBTI8' },
    { src: '/demo/basketball-2.jpg', alt: 'A basketball on a blue and red court', by: 'Jeremy Wallace', source: 'https://unsplash.com/photos/_XjW3oN8UOE' },
  ],
  badminton: [
    { src: '/demo/badminton.jpg', alt: 'A badminton racket and two shuttlecocks on green', by: 'Allison Saeng', source: 'https://unsplash.com/photos/VRqmHMYMq1c' },
    { src: '/demo/badminton-2.jpg', alt: 'Two shuttlecocks resting on a racket', by: 'Tony Chen', source: 'https://unsplash.com/photos/sURl3RaOAzU' },
  ],
  'table-tennis': [
    { src: '/demo/table-tennis.jpg', alt: 'Two red table tennis bats and a ball on white', by: 'Call Me Fred', source: 'https://unsplash.com/photos/FRpXSvg1ZPA' },
    { src: '/demo/table-tennis-2.jpg', alt: 'Table tennis bats and an orange ball on a blue table', by: 'Inkiipow', source: 'https://unsplash.com/photos/7h9wGq4IUdE' },
  ],
  'training-cones': [
    { src: '/demo/training-cones.jpg', alt: 'Yellow disc cones set out on a grass field', by: 'oghenovo egbegbedia', source: 'https://unsplash.com/photos/vsJsZmm0zv4' },
    { src: '/demo/training-cones-2.jpg', alt: 'A yellow disc cone on grass', by: 'julio Galvao', source: 'https://unsplash.com/photos/QbOGgJasjWE' },
  ],
  'yoga-mats': [
    { src: '/demo/yoga-mats.jpg', alt: 'A pile of rolled yoga mats in many colours', by: 'SURYA DEEPAK', source: 'https://unsplash.com/photos/KS97Iip-GLg' },
    { src: '/demo/yoga-mats-2.jpg', alt: 'Blue yoga mats rolled in a rack on a wooden floor', by: 'Taylor Heery', source: 'https://unsplash.com/photos/ISzGaQuB5Tk' },
  ],
  'classroom-desk': [
    { src: '/demo/classroom-desk.jpg', alt: 'Rows of white student desks and chairs in a bright classroom', by: 'mouad bouallayel', source: 'https://unsplash.com/photos/Y4pvI2pFkTY' },
    { src: '/demo/classroom-desk-2.jpg', alt: 'Classroom desks and chairs by sunlit windows', by: 'Allen Y', source: 'https://unsplash.com/photos/rkH8YVmjQ4w' },
  ],
  'stacking-chairs': [
    { src: '/demo/stacking-chairs.jpg', alt: 'Stacked chairs in pastel colours against a white wall', by: 'Pascal Bullan', source: 'https://unsplash.com/photos/YS9-cEQh4bs' },
    { src: '/demo/stacking-chairs-2.jpg', alt: 'Stacks of blue plastic chairs', by: 'Jonathan Lim', source: 'https://unsplash.com/photos/UPDixm9uYuk' },
  ],
  whiteboard: [
    { src: '/demo/whiteboard.jpg', alt: 'A whiteboard mounted on a white wall', by: 'Walls.io', source: 'https://unsplash.com/photos/0l-KfVEhpfE' },
    { src: '/demo/whiteboard-2.jpg', alt: 'A hand drawing a diagram on a whiteboard with a marker', by: 'Beatriz Cattel', source: 'https://unsplash.com/photos/ajTN690FnUg' },
  ],
  bookshelf: [
    { src: '/demo/bookshelf.jpg', alt: 'A tall wooden bookcase full of books', by: 'Eilis Garvey', source: 'https://unsplash.com/photos/fhOQfT1eVEA' },
    { src: '/demo/bookshelf-2.jpg', alt: 'Curved wooden shelves stacked with books', by: 'Yury Nam', source: 'https://unsplash.com/photos/ux1iYpfnTqo' },
  ],
  'steel-lockers': [
    { src: '/demo/steel-lockers.jpg', alt: 'A row of grey steel lockers', by: 'Joshua Hoehne', source: 'https://unsplash.com/photos/CAokgx1GGKE' },
    { src: '/demo/steel-lockers-2.jpg', alt: 'A school corridor lined with blue lockers', by: 'Christopher Ryan', source: 'https://unsplash.com/photos/yRqSdeq9_gg' },
  ],
  'teacher-desk': [
    { src: '/demo/teacher-desk.jpg', alt: 'A wooden desk with a lamp by a sunlit window', by: 'Annie Spratt', source: 'https://unsplash.com/photos/Rjp8UxEIJ38' },
  ],
  'kids-chairs': [
    { src: '/demo/kids-chairs.jpg', alt: 'Four colourful wooden children\'s chairs on a lawn', by: 'Marvin Alexander Avila', source: 'https://unsplash.com/photos/YM9nURZLxSE' },
    { src: '/demo/kids-chairs-2.jpg', alt: 'Brightly painted wooden chairs in a group', by: 'Eduardo Casajús Gorostiaga', source: 'https://unsplash.com/photos/_iGS6IeV3oM' },
  ],
  notebooks: [
    { src: '/demo/notebooks.jpg', alt: 'Three notebooks, one open, on a teal table', by: 'shen tony', source: 'https://unsplash.com/photos/V4t3tyU13TQ' },
    { src: '/demo/notebooks-2.jpg', alt: 'An open lined notebook beside a black notebook on pink', by: 'Cinthya González', source: 'https://unsplash.com/photos/WvbO6LO2OUA' },
  ],
  pencils: [
    { src: '/demo/pencils.jpg', alt: 'A sharpened yellow pencil on white', by: 'Solen Feyissa', source: 'https://unsplash.com/photos/N-GpAMItcPc' },
    { src: '/demo/pencils-2.jpg', alt: 'A mesh cup filled with pencils', by: 'Halima Bouchouicha', source: 'https://unsplash.com/photos/tFb0S3RoVEs' },
  ],
  'coloured-pencils': [
    { src: '/demo/coloured-pencils.jpg', alt: 'Coloured pencils arranged in a circle of tips', by: 'salvatore ventura', source: 'https://unsplash.com/photos/nNe4HwY_iY0' },
    { src: '/demo/coloured-pencils-2.jpg', alt: 'Coloured pencils lined up on a white surface', by: 'Jess Bailey', source: 'https://unsplash.com/photos/l3N9Q27zULw' },
  ],
  crayons: [
    { src: '/demo/crayons.jpg', alt: 'A stack of wax crayons on white', by: 'Nik', source: 'https://unsplash.com/photos/m8qFTh2qcTQ' },
    { src: '/demo/crayons-2.jpg', alt: 'A row of crayons with colour strokes below', by: 'Townsend Walton', source: 'https://unsplash.com/photos/1rcbDFJnLLM' },
  ],
  markers: [
    { src: '/demo/markers.jpg', alt: 'Four whiteboard markers on a red surface', by: 'Hitomi Bremmer', source: 'https://unsplash.com/photos/Sm92BpflTeA' },
    { src: '/demo/markers-2.jpg', alt: 'Colourful marker pens in a container', by: 'Alexander von Schulz', source: 'https://unsplash.com/photos/5zj9WZqn2Hg' },
  ],
  watercolours: [
    { src: '/demo/watercolours.jpg', alt: 'Watercolour paint palettes with brushes', by: 'Nicole Almendrada', source: 'https://unsplash.com/photos/oIcwk0nS0bs' },
    { src: '/demo/watercolours-2.jpg', alt: 'A watercolour palette with a paintbrush', by: 'Glen Carrie', source: 'https://unsplash.com/photos/J-PYjAqd2HU' },
  ],
  chalk: [
    { src: '/demo/chalk.jpg', alt: 'Coloured chalk sticks on a grey cloth', by: 'Daniel Watson', source: 'https://unsplash.com/photos/IEtUye-b28A' },
    { src: '/demo/chalk-2.jpg', alt: 'Pastel chalk sticks on a blackboard', by: 'Maria Kovalets', source: 'https://unsplash.com/photos/5FNts_eB0aM' },
  ],
  'geometry-set': [
    { src: '/demo/geometry-set.jpg', alt: 'A wooden ruler, protractor and set square on blue', by: 'Ranurte', source: 'https://unsplash.com/photos/mYwvdQpLuE0' },
    { src: '/demo/geometry-set-2.jpg', alt: 'A protractor resting on a steel ruler', by: 'Joachim Schnürle', source: 'https://unsplash.com/photos/du-ha_RgsN4' },
  ],
  'school-shirt': [
    { src: '/demo/school-shirt.jpg', alt: 'A white shirt on a wooden hanger', by: 'Vanessa Rauer', source: 'https://unsplash.com/photos/WfEoXGtlQ6E' },
    { src: '/demo/school-shirt-2.jpg', alt: 'White button-up shirts on hangers', by: 'Nimble Made', source: 'https://unsplash.com/photos/hMMXhKSZk7k' },
  ],
  blazer: [
    { src: '/demo/blazer.jpg', alt: 'A navy blazer on a hanger against a wall', by: 'Vetrivel Viswanathar', source: 'https://unsplash.com/photos/LkR6zTayf-o' },
    { src: '/demo/blazer-2.jpg', alt: 'A dark blazer on a hanger outdoors', by: 'Victoria Priessnitz', source: 'https://unsplash.com/photos/VsCBt8j-qg4' },
  ],
  'school-tie': [
    { src: '/demo/school-tie.jpg', alt: 'Striped neckties in yellow, green and grey', by: 'Rhii Photography', source: 'https://unsplash.com/photos/Xy6FpnFyVjo' },
    { src: '/demo/school-tie-2.jpg', alt: 'A rolled navy tie with a paisley pattern', by: 'Joseph Bou Chalhoub', source: 'https://unsplash.com/photos/zaQIymZs0fI' },
  ],
  'school-shoes': [
    { src: '/demo/school-shoes.jpg', alt: 'A pair of black leather dress shoes', by: 'Husien Bisky', source: 'https://unsplash.com/photos/SLIorbhV9iE' },
    { src: '/demo/school-shoes-2.jpg', alt: 'Black leather lace-up shoes on a wooden surface', by: 'Jordan Whitfield', source: 'https://unsplash.com/photos/RnPqv7KkKBU' },
  ],
  backpack: [
    { src: '/demo/backpack.jpg', alt: 'A yellow backpack beside a pencil cup and books', by: 'The Design Lady', source: 'https://unsplash.com/photos/C7eQtdkINpc' },
    { src: '/demo/backpack-2.jpg', alt: 'Black and brown backpacks side by side', by: 'Wiser by the Mile', source: 'https://unsplash.com/photos/1Frndjy7tkM' },
  ],
  'sports-polo': [
    { src: '/demo/sports-polo.jpg', alt: 'A white polo shirt hanging on a wooden ladder', by: 'Mediamodifier', source: 'https://unsplash.com/photos/F5i3PZXYkvY' },
    { src: '/demo/sports-polo-2.jpg', alt: 'Three folded polo shirts in navy, white and grey', by: 'TuanAnh Blue', source: 'https://unsplash.com/photos/K1qq6F09FhY' },
  ],
  'school-socks': [
    { src: '/demo/school-socks.jpg', alt: 'A pair of dark green ribbed socks', by: 'NIKHIL', source: 'https://unsplash.com/photos/8Al2ylhlCYk' },
    { src: '/demo/school-socks-2.jpg', alt: 'Three knitted socks in grey, purple and yellow', by: 'Mockup Graphics', source: 'https://unsplash.com/photos/YHmZBuNCLvQ' },
  ],
  'textbook-set': [
    { src: '/demo/textbook-set.jpg', alt: 'A stack of books on a white shelf', by: 'Fiona Murray-deGraaff', source: 'https://unsplash.com/photos/XGvaVhWV-yw' },
    { src: '/demo/textbook-set-2.jpg', alt: 'A tall stack of books', by: 'emma soupart', source: 'https://unsplash.com/photos/RCQ3OFg1hQA' },
  ],
  atlas: [
    { src: '/demo/atlas.jpg', alt: 'An open atlas with a compass on a wooden table', by: 'Chris Lawton', source: 'https://unsplash.com/photos/o0l-M8W_7wA' },
    { src: '/demo/atlas-2.jpg', alt: 'A small map book open on wood', by: 'Ryan Waring', source: 'https://unsplash.com/photos/6V2vCZ2hYtY' },
  ],
  dictionary: [
    { src: '/demo/dictionary.jpg', alt: 'A thick dictionary lying open on a table', by: 'Pisit Heng', source: 'https://unsplash.com/photos/FQvadXmA524' },
    { src: '/demo/dictionary-2.jpg', alt: 'Close-up of dictionary pages', by: 'Waldemar Brandt', source: 'https://unsplash.com/photos/U3Ptj3jafX8' },
  ],
  'picture-books': [
    { src: '/demo/picture-books.jpg', alt: 'A stack of children\'s picture books with a mug', by: 'Annie Spratt', source: 'https://unsplash.com/photos/O1TNdLNvJLM' },
    { src: '/demo/picture-books-2.jpg', alt: 'Colourful children\'s books displayed together', by: 'Thomas Underwood', source: 'https://unsplash.com/photos/ha-0ijjtDyg' },
  ],
  'library-classics': [
    { src: '/demo/library-classics.jpg', alt: 'Clothbound classic novels with ornate spines', by: 'Elena Kloppenburg', source: 'https://unsplash.com/photos/B6FOuNAYpYI' },
    { src: '/demo/library-classics-2.jpg', alt: 'A row of hardback classics on a shelf', by: 'James', source: 'https://unsplash.com/photos/v5gIzrQ_P60' },
  ],
  globe: [
    { src: '/demo/globe.jpg', alt: 'A desk globe on a brass stand by a window', by: 'Subhash Nusetti', source: 'https://unsplash.com/photos/9tmrYLRL7Ww' },
    { src: '/demo/globe-2.jpg', alt: 'A desk globe in a warmly lit room', by: 'Kyle Glenn', source: 'https://unsplash.com/photos/nXt5HtLmlgE' },
  ],
  workbooks: [
    { src: '/demo/workbooks.jpg', alt: 'An open blank notebook with a pen', by: 'engin akyurt', source: 'https://unsplash.com/photos/IZj7vckPGiw' },
    { src: '/demo/workbooks-2.jpg', alt: 'A spiral notebook with handwritten lettering', by: 'camila waz', source: 'https://unsplash.com/photos/FqGk-S91YyI' },
  ],
  laptop: [
    { src: '/demo/laptop.jpg', alt: 'An open silver laptop on a white table', by: 'Giorgio Trovato', source: 'https://unsplash.com/photos/8krX0HkXw8c' },
    { src: '/demo/laptop-2.jpg', alt: 'A laptop on a light wooden sideboard', by: 'Kari Shea', source: 'https://unsplash.com/photos/1SAnrIxw5OY' },
  ],
  projector: [
    { src: '/demo/projector.jpg', alt: 'A white projector on a table', by: 'Dylan Calluy', source: 'https://unsplash.com/photos/WU4ek4KCyjw' },
    { src: '/demo/projector-2.jpg', alt: 'A compact white projector on a shelf', by: 'Projector1', source: 'https://unsplash.com/photos/TiHLKH9qvEo' },
  ],
  tablet: [
    { src: '/demo/tablet.jpg', alt: 'A tablet and stylus on a grey table', by: 'Francois Hoang', source: 'https://unsplash.com/photos/15LQr2QttqU' },
    { src: '/demo/tablet-2.jpg', alt: 'A tablet with a stylus on a grey cushion', by: 'Kelly Sikkema', source: 'https://unsplash.com/photos/ipgtlzD86O4' },
  ],
  headphones: [
    { src: '/demo/headphones.jpg', alt: 'Black over-ear headphones on a yellow background', by: 'C D-X', source: 'https://unsplash.com/photos/PDX_a_82obo' },
    { src: '/demo/headphones-2.jpg', alt: 'Black wireless headphones on a taupe background', by: 'Luke Peterson', source: 'https://unsplash.com/photos/lUMj2Zv5HUE' },
  ],
  'robotics-kit': [
    { src: '/demo/robotics-kit.jpg', alt: 'An electronics kit with boards, sensors and batteries laid out', by: 'Robin Glauser', source: 'https://unsplash.com/photos/zP7X_B86xOg' },
    { src: '/demo/robotics-kit-2.jpg', alt: 'A microcontroller board on a dark surface', by: 'Vishnu Mohanan', source: 'https://unsplash.com/photos/kyDsOF8gsIA' },
  ],
  '3d-printer': [
    { src: '/demo/3d-printer.jpg', alt: 'A 3D printer with orange parts on a workbench', by: 'Jakub Żerdzicki', source: 'https://unsplash.com/photos/gJ8bkUlUFkY' },
    { src: '/demo/3d-printer-2.jpg', alt: 'A row of 3D printers printing blue parts', by: 'Minku Kang', source: 'https://unsplash.com/photos/aCniNTiIFd8' },
  ],
  speaker: [
    { src: '/demo/speaker.jpg', alt: 'A small white portable speaker on a wooden table', by: 'Nicolas J Leclercq', source: 'https://unsplash.com/photos/gbG65gRAGx4' },
    { src: '/demo/speaker-2.jpg', alt: 'An oval grey portable speaker on white', by: 'Lynda Sanchez', source: 'https://unsplash.com/photos/-WB52caEpmI' },
  ],
  'desktop-computer': [
    { src: '/demo/desktop-computer.jpg', alt: 'An all-in-one desktop computer on a light desk', by: 'Amy Hirschi', source: 'https://unsplash.com/photos/9EFF087BPXk' },
    { src: '/demo/desktop-computer-2.jpg', alt: 'A desktop computer with keyboard on a desk by a window', by: 'Humberto Arellano', source: 'https://unsplash.com/photos/EfMpWSSCnqk' },
  ],
  'mop-bucket': [
    { src: '/demo/mop-bucket.jpg', alt: 'A mop and bucket with cleaning powder', by: 'Spruce Refillable Cleaning', source: 'https://unsplash.com/photos/DyM3Cv1r4I0' },
    { src: '/demo/mop-bucket-2.jpg', alt: 'A yellow mop and bucket against a plum wall', by: 'Nellie Adamyan', source: 'https://unsplash.com/photos/qcmH5i-oTVc' },
  ],
  broom: [
    { src: '/demo/broom.jpg', alt: 'A straw broom hanging on a grey wall', by: 'Saskia Wustefeld', source: 'https://unsplash.com/photos/FVwK84jBaYk' },
    { src: '/demo/broom-2.jpg', alt: 'A dustpan and brush hanging on a white wall', by: 'Jan Kopřiva', source: 'https://unsplash.com/photos/77La8Of1F9g' },
  ],
  'waste-bins': [
    { src: '/demo/waste-bins.jpg', alt: 'Four coloured waste bins against a grey wall', by: 'Pawel Czerwinski', source: 'https://unsplash.com/photos/RkIsyD_AVvc' },
    { src: '/demo/waste-bins-2.jpg', alt: 'Compost, waste and recycling bins outdoors', by: 'Nareeta Martin', source: 'https://unsplash.com/photos/FFoG7PKNYjpM' },
  ],
  sanitiser: [
    { src: '/demo/sanitiser.jpg', alt: 'A bottle of hand cleansing gel on a pale background', by: 'Neil Bates', source: 'https://unsplash.com/photos/tAZElyZEm40' },
    { src: '/demo/sanitiser-2.jpg', alt: 'A steel soap dispenser on a washroom counter', by: 'Declan Sun', source: 'https://unsplash.com/photos/djjCecl-T4U' },
  ],
  'paper-towels': [
    { src: '/demo/paper-towels.jpg', alt: 'Shelves stacked with paper tissue rolls', by: 'Konstantin Volke', source: 'https://unsplash.com/photos/51RXOjT9koo' },
    { src: '/demo/paper-towels-2.jpg', alt: 'A pile of white tissue rolls', by: 'colourblindkevin.art', source: 'https://unsplash.com/photos/jEMcrcWSf3M' },
  ],
  'cleaning-spray': [
    { src: '/demo/cleaning-spray.jpg', alt: 'A pink spray bottle on a blue background', by: 'Parth Shah', source: 'https://unsplash.com/photos/940wS2deo9k' },
    { src: '/demo/cleaning-spray-2.jpg', alt: 'A blue spray bottle beside a paper towel roll', by: 'Crystal Chabot', source: 'https://unsplash.com/photos/9gzU1mtTzWM' },
  ],
  'first-aid-kit': [
    { src: '/demo/first-aid-kit.jpg', alt: 'A green first aid bag in a white cabinet', by: 'Rhii Photography', source: 'https://unsplash.com/photos/t-wsT0Wdeyw' },
    { src: '/demo/first-aid-kit-2.jpg', alt: 'An open first aid bag full of supplies', by: 'Mat Napo', source: 'https://unsplash.com/photos/MaKsx8JNbiI' },
  ],
};
/** Editorial images: hero, col-lab, col-sports, col-new-year, cat-lab ... */
export const EDITORIAL: Record<string, Photo> = {
  hero: { src: '/demo/hero.jpg', alt: 'A bright classroom with tall windows onto autumn trees', by: 'Azzedine Rouichi', source: 'https://unsplash.com/photos/Dejn-RoSefs' },
  'col-lab': { src: '/demo/col-lab.jpg', alt: 'A bright science lab bench with a microscope and instruments', by: 'Trnava University', source: 'https://unsplash.com/photos/_9xRHrMOjeg' },
  'col-sports': { src: '/demo/col-sports.jpg', alt: 'Cricket stumps on the pitch in a stadium', by: 'Sudhakar Chandra', source: 'https://unsplash.com/photos/euwSpNi8K2s' },
  // The first choice (a sticker-covered laptop) fought the headline laid over it; the backpacks are calm.
  'col-new-year': { src: '/demo/backpack-2.jpg', alt: 'Black and brown backpacks side by side', by: 'Wiser by the Mile', source: 'https://unsplash.com/photos/1Frndjy7tkM' },
  'cat-lab': { src: '/demo/cat-lab.jpg', alt: 'A row of microscopes on a lab bench', by: 'Ousa Chea', source: 'https://unsplash.com/photos/gKUC4TMhOiY' },
  'cat-sports': { src: '/demo/cat-sports.jpg', alt: 'A red running track beside a green field', by: 'Samuel Ramos', source: 'https://unsplash.com/photos/AGI3ftMFGTA' },
  'cat-furniture': { src: '/demo/cat-furniture.jpg', alt: 'A sunny classroom with wooden desks and chairs', by: 'Nathan Cima', source: 'https://unsplash.com/photos/Qw6wa96IvvQ' },
  'cat-stationery': { src: '/demo/cat-stationery.jpg', alt: 'Buckets of coloured pencils, pens and scissors', by: 'Laura Rivera', source: 'https://unsplash.com/photos/ArH3dtoDQc0' },
  'cat-uniforms': { src: '/demo/cat-uniforms.jpg', alt: 'Shirts in many colours hanging on a rail', by: 'Parker Burchfield', source: 'https://unsplash.com/photos/tvG4WvjgsEY' },
  'cat-books': { src: '/demo/cat-books.jpg', alt: 'A library with tall windows, bookshelves and reading tables', by: 'Drahomír Hugo Posteby-Mach', source: 'https://unsplash.com/photos/n4y3eiQSIoc' },
  'cat-tech': { src: '/demo/cat-tech.jpg', alt: 'Two desktop computers on a desk by a window', by: 'Duskfall Crew', source: 'https://unsplash.com/photos/4pNYr-ftf3g' },
  'cat-housekeeping': { src: '/demo/cat-housekeeping.jpg', alt: 'Gloved hands cleaning a desk with a spray and cloth', by: 'Towfiqu barbhuiya', source: 'https://unsplash.com/photos/-9gPKrsbGmc' },
};
/** Products whose photo is of a substitute; the code renames the product. */
export const SUBSTITUTES: Record<string, string> = {
  'bunsen-burner': 'Conical flasks (set of 3)',
  'lab-balance': 'Beam balance scale',
};
