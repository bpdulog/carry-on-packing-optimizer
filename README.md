# Minimalist Carry-On Packing & Weight Optimizer

A visual, constraint-based one-bag packing planner built around strict overhead carry-on dimensions (e.g., `22" × 14" × 7"`) and airline weight limits. Zero dependencies, pure HTML/CSS/JS, designed for **GitHub Pages**.

## Features

- **Strict Carry-On Constraints**: Presets for `22" × 14" × 7"` (7 kg), US/International (`22" × 14" × 9"`, 10 kg), EU/Budget, and Underseat Personal bags, plus custom dimension, airline limit, and empty-bag tare weight controls.
- **Rotatable 3D-Style Suitcase**: Drag gear from the locker into the open suitcase, or use **+ Pack**. Drag the case or use the rotate controls to change the view. Packed shapes represent estimated volume, with remaining capacity and overages shown in the readout.
- **Real-Time Weight & Volume Utilization**: Live stacked category volume bars, tare-vs-gear weight budget bars, and metric/imperial (`kg/g` vs `lb/oz`) toggle.
- **Weather-Layering Checklists**: Evaluates packed gear against Temperate, Cold/Alpine, or Tropical layering requirements with one-click `+ Add` suggestions.
- **Shareable URL & JSON State**: Encode your full pack configuration into a `#s=...` URL hash or JSON export/import—no database needed.

## Testing & Deployment

Run unit tests with Node.js:

```bash
node --test tests/model.test.js
```

Deploy to GitHub Pages from `main` `/ (root)` (`.nojekyll` included).
