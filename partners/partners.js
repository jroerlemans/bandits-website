const partnerFilters = document.querySelector('.partner-filters');
const categoryButtons = partnerFilters.querySelectorAll('button');

function selectCategory(selectedButton) {
  categoryButtons.forEach(button => {
    const isSelected = button === selectedButton;
    button.setAttribute('aria-pressed', String(isSelected));
    document.getElementById(button.getAttribute('aria-controls')).hidden = !isSelected;
  });
}

categoryButtons.forEach(button => {
  button.addEventListener('click', () => selectCategory(button));
});

selectCategory(partnerFilters.querySelector('[aria-pressed="true"]'));
partnerFilters.hidden = false;
